from contextlib import closing, contextmanager
import os
import sqlite3
import ssl
from flask import Flask, request, jsonify
import pymysql
from pymysql.constants import CLIENT

app = Flask(__name__)

DB_TYPE = os.getenv("DB_TYPE", "sqlite").strip().lower()
DB_PATH = os.getenv("DB_PATH", "/app/data/users.db")
DB_HOST = os.getenv("DB_HOST", "")
DB_PORT = int(os.getenv("DB_PORT", "3306"))
DB_NAME = os.getenv("DB_NAME", "users_db")
DB_USER = os.getenv("DB_USER", "")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_SSL = os.getenv("DB_SSL", "false").strip().lower() == "true"
PORT = int(os.getenv("PORT", "8000"))

PH = "%s" if DB_TYPE == "mysql" else "?"
INTEGRITY_ERRORS = (sqlite3.IntegrityError, pymysql.err.IntegrityError)


def _get_mysql_ssl():
    if not DB_SSL:
        return None
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


@contextmanager
def get_db():
    if DB_TYPE == "sqlite":
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
    elif DB_TYPE == "mysql":
        conn = pymysql.connect(
            host=DB_HOST,
            port=DB_PORT,
            user=DB_USER,
            password=DB_PASSWORD,
            database=DB_NAME,
            cursorclass=pymysql.cursors.DictCursor,
            client_flag=CLIENT.FOUND_ROWS,
            connect_timeout=10,
            ssl=_get_mysql_ssl(),
        )
    else:
        raise ValueError(f"Unsupported DB_TYPE: '{DB_TYPE}'. Use 'sqlite' or 'mysql'.")

    try:
        yield conn
    finally:
        conn.close()


def serialize_user(row):
    user = dict(row)
    created_at = user.get("created_at")
    if hasattr(created_at, "strftime"):
        user["created_at"] = created_at.strftime("%Y-%m-%d %H:%M:%S")
    return user


def init_db():
    if DB_TYPE == "sqlite":
        db_dir = os.path.dirname(DB_PATH)
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)
        create_table_sql = """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """
    elif DB_TYPE == "mysql":
        missing = [k for k, v in (("DB_HOST", DB_HOST), ("DB_USER", DB_USER), ("DB_PASSWORD", DB_PASSWORD)) if not v]
        if missing:
            raise ValueError(f"Missing required MySQL environment variables: {', '.join(missing)}")
        create_table_sql = """
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """
    else:
        raise ValueError(f"Unsupported DB_TYPE: '{DB_TYPE}'. Use 'sqlite' or 'mysql'.")

    with get_db() as conn:
        with closing(conn.cursor()) as cursor:
            cursor.execute(create_table_sql)
        conn.commit()

    if DB_TYPE == "sqlite":
        print(f"Users database initialized (SQLite) at {DB_PATH}")
    else:
        print(f"Users database initialized (MySQL/RDS) at {DB_HOST}:{DB_PORT}/{DB_NAME}")


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "UP", "service": "users-api", "database": DB_TYPE}), 200


# 1. Registrar usuario
@app.route("/users", methods=["POST"])
def create_user():
    data = request.get_json(silent=True) or {}
    name = data.get("name")
    email = data.get("email")
    password = data.get("password")

    if not name or not email or not password:
        return jsonify({"error": "name, email and password are required"}), 400

    try:
        with get_db() as conn:
            with closing(conn.cursor()) as cursor:
                cursor.execute(
                    f"INSERT INTO users (name, email, password) VALUES ({PH}, {PH}, {PH})",
                    (name, email, password),
                )
                user_id = cursor.lastrowid
            conn.commit()
            return jsonify({
                "message": "User registered successfully",
                "user": {"id": user_id, "name": name, "email": email},
            }), 201
    except INTEGRITY_ERRORS:
        return jsonify({"error": "User with this email already exists"}), 409
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# 2. Consultar lista de usuarios
@app.route("/users", methods=["GET"])
def list_users():
    try:
        with get_db() as conn:
            with closing(conn.cursor()) as cursor:
                cursor.execute("SELECT id, name, email, created_at FROM users")
                rows = cursor.fetchall()
            users = [serialize_user(row) for row in rows]
            return jsonify(users), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# 3. Consultar usuario por ID
@app.route("/users/<int:user_id>", methods=["GET"])
def get_user(user_id):
    try:
        with get_db() as conn:
            with closing(conn.cursor()) as cursor:
                cursor.execute(
                    f"SELECT id, name, email, created_at FROM users WHERE id = {PH}",
                    (user_id,),
                )
                row = cursor.fetchone()
            if not row:
                return jsonify({"error": "User not found"}), 404
            return jsonify(serialize_user(row)), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# 4. Actualizar usuario
@app.route("/users/<int:user_id>", methods=["PUT"])
def update_user(user_id):
    data = request.get_json(silent=True) or {}
    name = data.get("name")
    email = data.get("email")
    password = data.get("password")

    if not name or not email or not password:
        return jsonify({"error": "name, email and password are required"}), 400

    try:
        with get_db() as conn:
            with closing(conn.cursor()) as cursor:
                cursor.execute(
                    f"UPDATE users SET name = {PH}, email = {PH}, password = {PH} WHERE id = {PH}",
                    (name, email, password, user_id),
                )
                if cursor.rowcount == 0:
                    return jsonify({"error": "User not found"}), 404
            conn.commit()
            return jsonify({
                "message": "User updated successfully",
                "user": {"id": user_id, "name": name, "email": email},
            }), 200
    except INTEGRITY_ERRORS:
        return jsonify({"error": "Email already in use by another user"}), 409
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# 5. Eliminar usuario
@app.route("/users/<int:user_id>", methods=["DELETE"])
def delete_user(user_id):
    try:
        with get_db() as conn:
            with closing(conn.cursor()) as cursor:
                cursor.execute(f"DELETE FROM users WHERE id = {PH}", (user_id,))
                if cursor.rowcount == 0:
                    return jsonify({"error": "User not found"}), 404
            conn.commit()
            return jsonify({"message": f"User {user_id} deleted successfully"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=PORT)
