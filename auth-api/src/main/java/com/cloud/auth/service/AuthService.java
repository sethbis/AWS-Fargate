package com.cloud.auth.service;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.File;
import java.sql.*;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    @Value("${db.type:sqlite}")
    private String rawDbType;

    @Value("${db.path:/app/data/auth.db}")
    private String dbPath;

    @Value("${db.host:}")
    private String dbHost;

    @Value("${db.port:3306}")
    private String dbPort;

    @Value("${db.name:auth_db}")
    private String dbName;

    @Value("${db.user:}")
    private String dbUser;

    @Value("${db.password:}")
    private String dbPassword;

    @Value("${db.ssl:false}")
    private boolean dbSsl;

    private String dbType;

    public String getDatabaseType() {
        return dbType;
    }

    private Connection getConnection() throws SQLException {
        if ("mysql".equals(dbType)) {
            String sslParams = dbSsl
                    ? "sslMode=REQUIRED"
                    : "sslMode=PREFERRED&allowPublicKeyRetrieval=true";
            String url = String.format(
                    "jdbc:mysql://%s:%s/%s?%s&connectTimeout=10000&socketTimeout=10000",
                    dbHost, dbPort, dbName, sslParams
            );
            return DriverManager.getConnection(url, dbUser, dbPassword);
        }
        return DriverManager.getConnection("jdbc:sqlite:" + dbPath);
    }

    @PostConstruct
    public void initDatabase() {
        dbType = rawDbType.trim().toLowerCase(Locale.ROOT);
        if (!"sqlite".equals(dbType) && !"mysql".equals(dbType)) {
            throw new IllegalStateException("Unsupported DB_TYPE: '" + rawDbType + "'. Use 'sqlite' or 'mysql'.");
        }

        if ("mysql".equals(dbType)) {
            if (dbHost.isBlank() || dbUser.isBlank() || dbPassword.isBlank()) {
                throw new IllegalStateException("Missing required MySQL environment variables: DB_HOST, DB_USER, DB_PASSWORD.");
            }
        } else {
            File file = new File(dbPath);
            if (file.getParentFile() != null) {
                file.getParentFile().mkdirs();
            }
        }

        try (Connection conn = getConnection(); Statement stmt = conn.createStatement()) {
            if ("mysql".equals(dbType)) {
                stmt.execute("""
                    CREATE TABLE IF NOT EXISTS users (
                        id INT AUTO_INCREMENT PRIMARY KEY,
                        username VARCHAR(100) NOT NULL UNIQUE,
                        password VARCHAR(255) NOT NULL
                    )
                """);

                stmt.execute("""
                    CREATE TABLE IF NOT EXISTS auth_logs (
                        id INT AUTO_INCREMENT PRIMARY KEY,
                        username VARCHAR(100) NOT NULL,
                        success INT NOT NULL,
                        message VARCHAR(255),
                        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                """);
            } else {
                stmt.execute("""
                    CREATE TABLE IF NOT EXISTS users (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        username TEXT NOT NULL UNIQUE,
                        password TEXT NOT NULL
                    )
                """);

                stmt.execute("""
                    CREATE TABLE IF NOT EXISTS auth_logs (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        username TEXT NOT NULL,
                        success INTEGER NOT NULL,
                        message TEXT,
                        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                """);
            }

            boolean isEmpty = false;
            try (ResultSet rs = stmt.executeQuery("SELECT COUNT(*) AS total FROM users")) {
                if (rs.next() && rs.getInt("total") == 0) {
                    isEmpty = true;
                }
            }

            if (isEmpty) {
                String insertPrefix = "mysql".equals(dbType) ? "INSERT IGNORE INTO" : "INSERT OR IGNORE INTO";
                stmt.execute(insertPrefix + " users (username, password) VALUES ('admin', 'admin123')");
                stmt.execute(insertPrefix + " users (username, password) VALUES ('user1', 'password123')");
            }

            if ("mysql".equals(dbType)) {
                log.info("Auth database initialized (MySQL/RDS) at {}:{}/{}", dbHost, dbPort, dbName);
            } else {
                log.info("Auth database initialized (SQLite) at {}", dbPath);
            }
        } catch (SQLException e) {
            throw new RuntimeException("Error initializing " + dbType + " database: " + e.getMessage(), e);
        }
    }

    public boolean register(String username, String password) {
        String sql = "INSERT INTO users (username, password) VALUES (?, ?)";
        try (Connection conn = getConnection(); PreparedStatement pstmt = conn.prepareStatement(sql)) {
            pstmt.setString(1, username);
            pstmt.setString(2, password);
            pstmt.executeUpdate();
            return true;
        } catch (SQLException e) {
            boolean isDuplicate = e instanceof SQLIntegrityConstraintViolationException
                    || e.getErrorCode() == 1062
                    || (e.getMessage() != null && e.getMessage().toUpperCase(Locale.ROOT).contains("UNIQUE"));
            if (!isDuplicate) {
                log.error("Error registering user: {}", e.getMessage(), e);
            }
            return false;
        }
    }

    public boolean validateLogin(String username, String password) {
        String sql = "SELECT id FROM users WHERE username = ? AND password = ?";
        boolean isValid = false;

        try (Connection conn = getConnection(); PreparedStatement pstmt = conn.prepareStatement(sql)) {
            pstmt.setString(1, username);
            pstmt.setString(2, password);
            try (ResultSet rs = pstmt.executeQuery()) {
                isValid = rs.next();
            }

            // Registrar log de intento de autenticacion
            String logSql = "INSERT INTO auth_logs (username, success, message) VALUES (?, ?, ?)";
            try (PreparedStatement logPstmt = conn.prepareStatement(logSql)) {
                logPstmt.setString(1, username != null ? username : "unknown");
                logPstmt.setInt(2, isValid ? 1 : 0);
                logPstmt.setString(3, isValid ? "Credenciales validas" : "Credenciales invalidas");
                logPstmt.executeUpdate();
            }
        } catch (SQLException e) {
            log.error("Error validating login: {}", e.getMessage(), e);
        }

        return isValid;
    }

    public List<Map<String, Object>> getAuthLogs() {
        List<Map<String, Object>> logs = new ArrayList<>();
        String sql = "SELECT id, username, success, message, timestamp FROM auth_logs ORDER BY id DESC LIMIT 20";
        try (Connection conn = getConnection();
             Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(sql)) {

            while (rs.next()) {
                Map<String, Object> entry = new HashMap<>();
                entry.put("id", rs.getInt("id"));
                entry.put("username", rs.getString("username"));
                entry.put("success", rs.getInt("success") == 1);
                entry.put("message", rs.getString("message"));
                entry.put("timestamp", rs.getString("timestamp"));
                logs.add(entry);
            }
        } catch (SQLException e) {
            log.error("Error fetching auth logs: {}", e.getMessage(), e);
        }
        return logs;
    }
}
