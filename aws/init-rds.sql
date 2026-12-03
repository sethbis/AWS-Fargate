-- Inicializacion de bases de datos independientes en Amazon RDS (MySQL)
-- Reemplazar los marcadores <..._DB_PASSWORD> por contrasenas seguras antes de ejecutar.
-- NO subir contrasenas reales al repositorio GitHub.
-- Nota: Cada microservicio crea automaticamente sus tablas al iniciar.

CREATE DATABASE IF NOT EXISTS users_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS auth_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS orders_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS products_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Usuarios dedicados para aislar el acceso exclusivo de cada microservicio a su propia base de datos
CREATE USER IF NOT EXISTS 'users_svc'@'%' IDENTIFIED BY '<USERS_DB_PASSWORD>';
GRANT ALL PRIVILEGES ON users_db.* TO 'users_svc'@'%';

CREATE USER IF NOT EXISTS 'auth_svc'@'%' IDENTIFIED BY '<AUTH_DB_PASSWORD>';
GRANT ALL PRIVILEGES ON auth_db.* TO 'auth_svc'@'%';

CREATE USER IF NOT EXISTS 'orders_svc'@'%' IDENTIFIED BY '<ORDERS_DB_PASSWORD>';
GRANT ALL PRIVILEGES ON orders_db.* TO 'orders_svc'@'%';

CREATE USER IF NOT EXISTS 'products_svc'@'%' IDENTIFIED BY '<PRODUCTS_DB_PASSWORD>';
GRANT ALL PRIVILEGES ON products_db.* TO 'products_svc'@'%';

FLUSH PRIVILEGES;

SHOW DATABASES;
