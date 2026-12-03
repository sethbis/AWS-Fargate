const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 8003;
const DB_TYPE = (process.env.DB_TYPE || 'sqlite').trim().toLowerCase();
const DB_PATH = process.env.DB_PATH || '/app/data/products.db';
const DB_HOST = (process.env.DB_HOST || '').trim();
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10);
const DB_NAME = (process.env.DB_NAME || 'products_db').trim();
const DB_USER = (process.env.DB_USER || '').trim();
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_SSL = (process.env.DB_SSL || 'false').trim().toLowerCase() === 'true';

let sqliteDb = null;
let mysqlPool = null;

function run(sql, params = []) {
    if (DB_TYPE === 'mysql') {
        return mysqlPool.execute(sql, params).then(([result]) => ({
            lastID: result.insertId,
            changes: result.affectedRows
        }));
    }
    return new Promise((resolve, reject) => {
        sqliteDb.run(sql, params, function (err) {
            if (err) {
                return reject(err);
            }
            resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
}

function all(sql, params = []) {
    if (DB_TYPE === 'mysql') {
        return mysqlPool.execute(sql, params).then(([rows]) => rows);
    }
    return new Promise((resolve, reject) => {
        sqliteDb.all(sql, params, (err, rows) => {
            if (err) {
                return reject(err);
            }
            resolve(rows);
        });
    });
}

function get(sql, params = []) {
    if (DB_TYPE === 'mysql') {
        return mysqlPool.execute(sql, params).then(([rows]) => rows[0] || null);
    }
    return new Promise((resolve, reject) => {
        sqliteDb.get(sql, params, (err, row) => {
            if (err) {
                return reject(err);
            }
            resolve(row || null);
        });
    });
}

async function initDb() {
    if (DB_TYPE === 'sqlite') {
        const dbDir = path.dirname(DB_PATH);
        if (dbDir && !fs.existsSync(dbDir)) {
            fs.mkdirSync(dbDir, { recursive: true });
        }

        sqliteDb = await new Promise((resolve, reject) => {
            const conn = new sqlite3.Database(DB_PATH, (err) => {
                if (err) {
                    return reject(err);
                }
                resolve(conn);
            });
        });

        await run(`
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                price REAL NOT NULL,
                description TEXT,
                stock INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log(`Products database initialized (SQLite) at ${DB_PATH}`);
    } else if (DB_TYPE === 'mysql') {
        if (!DB_HOST || !DB_USER || !DB_PASSWORD) {
            throw new Error('Missing required MySQL environment variables: DB_HOST, DB_USER, DB_PASSWORD');
        }

        const poolConfig = {
            host: DB_HOST,
            port: DB_PORT,
            user: DB_USER,
            password: DB_PASSWORD,
            database: DB_NAME,
            waitForConnections: true,
            connectionLimit: 10,
            enableKeepAlive: true,
            connectTimeout: 10000,
            dateStrings: true
        };

        if (DB_SSL) {
            poolConfig.ssl = { rejectUnauthorized: false };
        }

        mysqlPool = mysql.createPool(poolConfig);

        await mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS products (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                price DOUBLE NOT NULL,
                description TEXT,
                stock INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log(`Products database initialized (MySQL/RDS) at ${DB_HOST}:${DB_PORT}/${DB_NAME}`);
    } else {
        throw new Error(`Unsupported DB_TYPE: '${DB_TYPE}'. Use 'sqlite' or 'mysql'.`);
    }
}

// Health check endpoint
app.get(['/health', '/products/health'], (req, res) => {
    res.status(200).json({ status: 'UP', service: 'products-api', database: DB_TYPE });
});

// 1. Registrar productos
app.post('/products', async (req, res) => {
    const { name, price, description, stock } = req.body || {};

    if (!name || price === undefined || stock === undefined) {
        return res.status(400).json({ error: 'name, price and stock are required' });
    }

    try {
        const result = await run(
            'INSERT INTO products (name, price, description, stock) VALUES (?, ?, ?, ?)',
            [name, price, description || '', stock]
        );
        res.status(201).json({
            message: 'Product registered successfully',
            product: {
                id: result.lastID,
                name,
                price,
                description: description || '',
                stock
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. Consultar la lista de productos
app.get('/products', async (req, res) => {
    try {
        const rows = await all('SELECT id, name, price, description, stock, created_at FROM products');
        res.status(200).json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3. Consultar un producto por su ID
app.get('/products/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
        return res.status(400).json({ error: 'Invalid product ID' });
    }

    try {
        const row = await get(
            'SELECT id, name, price, description, stock, created_at FROM products WHERE id = ?',
            [id]
        );
        if (!row) {
            return res.status(404).json({ error: 'Product not found' });
        }
        res.status(200).json(row);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Actualizar la información de un producto
app.put('/products/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
        return res.status(400).json({ error: 'Invalid product ID' });
    }

    const { name, price, description, stock } = req.body || {};
    if (!name || price === undefined || stock === undefined) {
        return res.status(400).json({ error: 'name, price and stock are required' });
    }

    try {
        const result = await run(
            'UPDATE products SET name = ?, price = ?, description = ?, stock = ? WHERE id = ?',
            [name, price, description || '', stock, id]
        );
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Product not found' });
        }
        res.status(200).json({
            message: `Product ${id} updated successfully`,
            product: { id, name, price, description: description || '', stock }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 5. Eliminar productos
app.delete('/products/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
        return res.status(400).json({ error: 'Invalid product ID' });
    }

    try {
        const result = await run('DELETE FROM products WHERE id = ?', [id]);
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Product not found' });
        }
        res.status(200).json({ message: `Product ${id} deleted successfully` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

async function startServer() {
    try {
        await initDb();
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`Products API listening on port ${PORT}`);
        });
    } catch (err) {
        console.error('Failed to initialize Products API:', err.message);
        process.exit(1);
    }
}

startServer();
