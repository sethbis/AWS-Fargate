# Despliegue de Microservicios en AWS ECS con Fargate y Amazon RDS

Arquitectura de cuatro microservicios independientes desarrollados en **Python, Java, Go y JavaScript**. Cada API utiliza una única implementación que selecciona el motor de base de datos mediante la variable de entorno `DB_TYPE`:

- **Entorno local (`DB_TYPE=sqlite`):** Docker Compose con cuatro bases de datos SQLite y cuatro volúmenes Docker independientes.
- **Entorno AWS (`DB_TYPE=mysql`):** Amazon ECR, Amazon ECS con AWS Fargate y **Amazon RDS (MySQL)** con una base de datos y un usuario dedicados por microservicio.

---

## Arquitectura del Sistema

```text
ENTORNO LOCAL (Docker Compose)
  Users API (:8000)    -> volumen users_sqlite_data    -> users.db
  Auth API (:8001)     -> volumen auth_sqlite_data     -> auth.db
  Orders API (:8002)   -> volumen orders_sqlite_data   -> orders.db
  Products API (:8003) -> volumen products_sqlite_data -> products.db

ENTORNO AWS (ECS con Fargate + Amazon RDS MySQL)
  Cliente HTTP
     ├── :8000 ──► ECS Service: users-api    (Python) ──► RDS MySQL: users_db    (usuario: users_svc)
     ├── :8001 ──► ECS Service: auth-api     (Java)   ──► RDS MySQL: auth_db     (usuario: auth_svc)
     ├── :8002 ──► ECS Service: orders-api   (Go)     ──► RDS MySQL: orders_db   (usuario: orders_svc)
     └── :8003 ──► ECS Service: products-api (Node)   ──► RDS MySQL: products_db (usuario: products_svc)
                                                               │
  Imágenes: Amazon ECR                                    Logs: Amazon CloudWatch (/ecs/<servicio>)
```

### Tabla de Microservicios

| Microservicio | Lenguaje / Framework | Funcionalidad | Puerto | BD Local (SQLite) | Volumen Docker | BD AWS (RDS MySQL) | Usuario MySQL | Dependencias |
|---|---|---|---|---|---|---|---|---|
| **Users API** | Python 3.11 / Flask | CRUD de usuarios | `8000` | `users.db` | `users_sqlite_data` | `users_db` | `users_svc` | `requirements.txt` |
| **Auth API** | Java 17 / Spring Boot | Autenticación y login | `8001` | `auth.db` | `auth_sqlite_data` | `auth_db` | `auth_svc` | `pom.xml` |
| **Orders API** | Go 1.22 / net/http | CRUD de pedidos | `8002` | `orders.db` | `orders_sqlite_data` | `orders_db` | `orders_svc` | `go.mod` / `go.sum` |
| **Products API** | JavaScript / Express | CRUD de productos | `8003` | `products.db` | `products_sqlite_data` | `products_db` | `products_svc` | `package.json` |

---

## Estructura del Repositorio

```text
.
├── users-api/                        # Microservicio en Python (Flask + SQLite / PyMySQL)
│   ├── app.py
│   ├── requirements.txt
│   └── Dockerfile
├── auth-api/                         # Microservicio en Java (Spring Boot + SQLite / MySQL JDBC)
│   ├── src/
│   ├── pom.xml
│   └── Dockerfile
├── orders-api/                       # Microservicio en Go (net/http + SQLite / go-sql-driver/mysql)
│   ├── main.go
│   ├── go.mod
│   ├── go.sum
│   └── Dockerfile
├── products-api/                     # Microservicio en JavaScript (Express + sqlite3 / mysql2)
│   ├── index.js
│   ├── package.json
│   └── Dockerfile
├── aws/
│   ├── init-rds.sql                  # Crea las 4 bases de datos y usuarios aislados en RDS MySQL
│   └── ecs/
│       ├── users-api-task-def.json   # Definición de tarea Fargate para Users API
│       ├── auth-api-task-def.json    # Definición de tarea Fargate para Auth API
│       ├── orders-api-task-def.json  # Definición de tarea Fargate para Orders API
│       └── products-api-task-def.json# Definición de tarea Fargate para Products API
├── docker-compose.yml                # Orquestación local con 4 volúmenes independientes
├── .env.example                      # Plantilla de variables de entorno (sin credenciales)
├── test-endpoints.sh                 # Script Bash de pruebas locales
├── test-endpoints.ps1                # Script PowerShell de pruebas locales
└── README.md
```

---

## Variables de Entorno

| Variable | Requerida | Valor por defecto | Descripción |
|---|---|---|---|
| `DB_TYPE` | No | `sqlite` | Motor a utilizar: `sqlite` (local) o `mysql` (Amazon RDS). |
| `DB_PATH` | Solo `sqlite` | `/app/data/<servicio>.db` | Ruta del archivo SQLite dentro del contenedor. |
| `DB_HOST` | Solo `mysql` | — | Endpoint de la instancia Amazon RDS MySQL. |
| `DB_PORT` | No | `3306` | Puerto de MySQL en RDS. |
| `DB_NAME` | Solo `mysql` | `users_db` / `auth_db` / `orders_db` / `products_db` | Base de datos exclusiva del microservicio. |
| `DB_USER` | Solo `mysql` | — | Usuario MySQL asignado exclusivamente al microservicio. |
| `DB_PASSWORD` | Solo `mysql` | — | Contraseña del usuario MySQL. |
| `DB_SSL` | No | `false` (`true` en ECS) | Si es `true`, exige conexión cifrada TLS/SSL con RDS. |
| `PORT` | No | `8000` / `8001` / `8002` / `8003` | Puerto HTTP de escucha del microservicio. |

> **Seguridad:** No subas credenciales, contraseñas ni claves de AWS al repositorio GitHub. Usa [.env.example](.env.example) únicamente como referencia.

---

## Parte 1. Ejecución Local (Docker Compose + SQLite)

1. **Construir y levantar los cuatro microservicios:**
   ```bash
   docker compose up -d --build
   ```

2. **Verificar que los cuatro contenedores están activos:**
   ```bash
   docker compose ps
   ```

3. **Ejecutar pruebas rápidas (opcional):**
   - Linux/macOS: `./test-endpoints.sh`
   - Windows PowerShell: `.\test-endpoints.ps1`

4. **Verificar persistencia local con SQLite:**
   ```bash
   docker compose down
   docker compose up -d
   curl http://localhost:8000/users
   ```
   Los registros deben mantenerse intactos porque cada servicio almacena su archivo `.db` en un volumen Docker independiente. *(Para eliminar contenedores y volúmenes: `docker compose down -v`.)*

---

## Parte 2. Publicación de Imágenes en Amazon ECR

Define las variables de tu cuenta y región AWS (ejemplo `us-east-1`):

```bash
export AWS_REGION=us-east-1
export AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
```

1. **Crear un repositorio ECR por microservicio:**
   ```bash
   for repo in users-api auth-api orders-api products-api; do
     aws ecr create-repository --repository-name "$repo" --region "$AWS_REGION"
   done
   ```

2. **Autenticar Docker en Amazon ECR:**
   ```bash
   aws ecr get-login-password --region "$AWS_REGION" | \
     docker login --username AWS --password-stdin "$ECR_URI"
   ```

3. **Construir, etiquetar y subir las cuatro imágenes (`linux/amd64` para Fargate `X86_64`):**
   ```bash
   for svc in users-api auth-api orders-api products-api; do
     docker build --platform linux/amd64 -t "$svc:latest" "./$svc"
     docker tag "$svc:latest" "$ECR_URI/$svc:latest"
     docker push "$ECR_URI/$svc:latest"
   done
   ```

4. **Verificar que las imágenes estén disponibles en ECR:**
   ```bash
   for repo in users-api auth-api orders-api products-api; do
     aws ecr list-images --repository-name "$repo" --region "$AWS_REGION"
   done
   ```

---

## Parte 3 y 4. Configuración de Amazon RDS (MySQL) y Despliegue en AWS ECS (Fargate)

### 1. Configurar Grupos de Seguridad (Security Groups)

En la misma VPC donde desplegarás ECS y RDS:

- **`ecs-microservices-sg` (para las tareas Fargate):**
  - Reglas de entrada (Inbound): TCP `8000`, `8001`, `8002` y `8003` desde `0.0.0.0/0` (o tu IP pública).
  - Reglas de salida (Outbound): todo el tráfico permitido (`0.0.0.0/0`).
- **`rds-microservices-sg` (para Amazon RDS MySQL):**
  - Reglas de entrada (Inbound): TCP `3306` con origen **`ecs-microservices-sg`**.
  - *(Temporalmente, para ejecutar `aws/init-rds.sql` desde tu equipo, agrega TCP `3306` desde tu IP pública y elimínala al finalizar.)*

### 2. Crear la instancia de Amazon RDS (MySQL) e inicializar las bases de datos

1. En **Amazon RDS**, crea una instancia **MySQL** (por ejemplo, plantilla Free Tier `db.t3.micro` o `db.t4g.micro`) asociada al grupo de seguridad `rds-microservices-sg`.
   - Si ejecutarás `aws/init-rds.sql` desde tu equipo local, habilita temporalmente *Public access* (puedes deshabilitarlo después de inicializar las bases).
2. Copia el **Endpoint** de la instancia RDS (`<RDS_ENDPOINT>`).
3. Crea una copia local de `aws/init-rds.sql`, reemplaza `<USERS_DB_PASSWORD>`, `<AUTH_DB_PASSWORD>`, `<ORDERS_DB_PASSWORD>` y `<PRODUCTS_DB_PASSWORD>` por contraseñas reales (sin modificar/subir el archivo con contraseñas al repo) y ejecútalo con el cliente `mysql`:
   ```bash
   mysql -h <RDS_ENDPOINT> -P 3306 -u <RDS_MASTER_USER> -p < init-rds-local.sql
   ```
   Esto crea las bases `users_db`, `auth_db`, `orders_db`, `products_db` y los usuarios `users_svc`, `auth_svc`, `orders_svc`, `products_svc`, cada uno con permisos **exclusivos** sobre su propia base de datos. Cada API crea automáticamente sus tablas al iniciar.

### 3. Verificar rol IAM (`ecsTaskExecutionRole`)

Asegúrate de contar con el rol `ecsTaskExecutionRole` (servicio de confianza `ecs-tasks.amazonaws.com`) con la política administrada `AmazonECSTaskExecutionRolePolicy` adjunta (permite descargar imágenes de ECR y enviar logs a CloudWatch). Si aún no existe:

```bash
aws iam create-role \
  --role-name ecsTaskExecutionRole \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}'

aws iam attach-role-policy \
  --role-name ecsTaskExecutionRole \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
```

### 4. Crear los grupos de logs en CloudWatch

```bash
for svc in users-api auth-api orders-api products-api; do
  aws logs create-log-group --log-group-name "/ecs/$svc" --region "$AWS_REGION"
done
```

### 5. Crear el clúster ECS

```bash
aws ecs create-cluster --cluster-name microservices-cluster --region "$AWS_REGION"
```

### 6. Registrar las definiciones de tarea (Task Definitions)

En una copia local de cada archivo en `aws/ecs/` (o directamente en la consola de AWS ECS), reemplaza:
- `<AWS_ACCOUNT_ID>`
- `<AWS_REGION>`
- `<RDS_ENDPOINT>`
- `<USERS_DB_PASSWORD>`, `<AUTH_DB_PASSWORD>`, `<ORDERS_DB_PASSWORD>`, `<PRODUCTS_DB_PASSWORD>`

> **Importante:** No hagas `git commit` de archivos JSON con contraseñas reales.

Registra las cuatro definiciones de tarea:

```bash
for svc in users-api auth-api orders-api products-api; do
  aws ecs register-task-definition \
    --cli-input-json "file://${svc}-task-def.local.json" \
    --region "$AWS_REGION"
done
```

*(Recursos configurados: `users-api`, `orders-api` y `products-api` usan `0.25 vCPU / 0.5 GB`; `auth-api` en Spring Boot usa `0.5 vCPU / 1 GB`.)*

### 7. Crear los cuatro servicios independientes en Fargate

Reemplaza `<SUBNET_1>,<SUBNET_2>` por subredes públicas de tu VPC y `<ECS_SG_ID>` por el ID de `ecs-microservices-sg`:

```bash
for svc in users-api auth-api orders-api products-api; do
  aws ecs create-service \
    --cluster microservices-cluster \
    --service-name "${svc}-service" \
    --task-definition "${svc}-task" \
    --desired-count 1 \
    --launch-type FARGATE \
    --network-configuration "awsvpcConfiguration={subnets=[<SUBNET_1>,<SUBNET_2>],securityGroups=[<ECS_SG_ID>],assignPublicIp=ENABLED}" \
    --region "$AWS_REGION"
done
```

Consulta la **IP pública** asignada a cada tarea en la consola de ECS (*Cluster → Service → Tasks → Task → Networking → Public IP*).

---

## Parte 5. Validación

En los ejemplos siguientes, reemplaza `<IP_USERS>`, `<IP_AUTH>`, `<IP_ORDERS>` e `<IP_PRODUCTS>` por `localhost` (en local) o por la IP pública de cada tarea Fargate (en AWS).

### 1. Verificar estado y motor de base de datos (`/health`)

```bash
curl http://<IP_USERS>:8000/health
curl http://<IP_AUTH>:8001/health
curl http://<IP_ORDERS>:8002/health
curl http://<IP_PRODUCTS>:8003/health
```

Respuesta esperada en AWS (ejemplo): `{"database":"mysql","service":"users-api","status":"UP"}` *(en local devuelve `"database":"sqlite"`)*.

### 2. Pruebas CRUD por microservicio

#### Users API — Python (Puerto `8000`)
```bash
curl -X POST http://<IP_USERS>:8000/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Carlos Gomez","email":"carlos@example.com","password":"securePass123"}'

curl http://<IP_USERS>:8000/users
curl http://<IP_USERS>:8000/users/1

curl -X PUT http://<IP_USERS>:8000/users/1 \
  -H "Content-Type: application/json" \
  -d '{"name":"Carlos Gomez Modificado","email":"carlos_mod@example.com","password":"newPassword987"}'

curl -X DELETE http://<IP_USERS>:8000/users/1
```

#### Auth API — Java (Puerto `8001`)
*(Usuarios iniciales creados automáticamente si la tabla está vacía: `admin` / `admin123` y `user1` / `password123`.)*
```bash
curl -X POST http://<IP_AUTH>:8001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'

curl -X POST http://<IP_AUTH>:8001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"wrongPassword"}'

curl -X POST http://<IP_AUTH>:8001/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"devuser","password":"mypassword"}'

curl http://<IP_AUTH>:8001/auth/logs
```

#### Orders API — Go (Puerto `8002`)
```bash
curl -X POST http://<IP_ORDERS>:8002/orders \
  -H "Content-Type: application/json" \
  -d '{"customer_name":"Empresa Cloud S.A.","product":"Servidor Fargate","quantity":3,"total":450.00,"status":"PENDING"}'

curl http://<IP_ORDERS>:8002/orders
curl http://<IP_ORDERS>:8002/orders/1

curl -X PUT http://<IP_ORDERS>:8002/orders/1 \
  -H "Content-Type: application/json" \
  -d '{"status":"COMPLETED"}'

curl -X DELETE http://<IP_ORDERS>:8002/orders/1
```

#### Products API — JavaScript (Puerto `8003`)
```bash
curl -X POST http://<IP_PRODUCTS>:8003/products \
  -H "Content-Type: application/json" \
  -d '{"name":"Teclado Mecanico","price":89.99,"description":"Switches Red RGB","stock":40}'

curl http://<IP_PRODUCTS>:8003/products
curl http://<IP_PRODUCTS>:8003/products/1

curl -X PUT http://<IP_PRODUCTS>:8003/products/1 \
  -H "Content-Type: application/json" \
  -d '{"name":"Teclado Custom","price":99.99,"description":"Switches Gateron","stock":35}'

curl -X DELETE http://<IP_PRODUCTS>:8003/products/1
```

### 3. Verificar datos y aislamiento en Amazon RDS

```sql
SELECT * FROM users_db.users;
SELECT * FROM auth_db.users;
SELECT * FROM auth_db.auth_logs;
SELECT * FROM orders_db.orders;
SELECT * FROM products_db.products;
```

Para comprobar aislamiento de permisos, conéctate con `users_svc` e intenta consultar `orders_db.orders`: MySQL debe denegar el acceso (`SELECT command denied`).

### 4. Verificar persistencia al reiniciar/reemplazar tareas en Fargate

1. Crea registros en las APIs.
2. Detén una tarea desde la consola de ECS (o fuerza un nuevo despliegue):
   ```bash
   aws ecs update-service \
     --cluster microservices-cluster \
     --service users-api-service \
     --force-new-deployment \
     --region "$AWS_REGION"
   ```
3. Espera a que Fargate levante la nueva tarea, obtén su nueva IP pública y realiza `GET http://<NUEVA_IP>:8000/users`. Los registros creados deben seguir disponibles en Amazon RDS.

### 5. Consultar logs en CloudWatch

Revisa los grupos `/ecs/users-api`, `/ecs/auth-api`, `/ecs/orders-api` y `/ecs/products-api` en la consola de CloudWatch o por CLI:

```bash
aws logs tail /ecs/users-api --follow --region "$AWS_REGION"
```

---

## Eliminación de Recursos en AWS

Al finalizar la actividad, elimina los recursos para evitar costos innecesarios:

```bash
# 1. Eliminar servicios ECS
for svc in users-api auth-api orders-api products-api; do
  aws ecs update-service --cluster microservices-cluster --service "${svc}-service" --desired-count 0 --region "$AWS_REGION"
  aws ecs delete-service --cluster microservices-cluster --service "${svc}-service" --force --region "$AWS_REGION"
done

# 2. Eliminar clúster ECS
aws ecs delete-cluster --cluster microservices-cluster --region "$AWS_REGION"

# 3. Eliminar instancia Amazon RDS (reemplaza <RDS_INSTANCE_ID>)
aws rds delete-db-instance --db-instance-identifier <RDS_INSTANCE_ID> --skip-final-snapshot --region "$AWS_REGION"

# 4. Eliminar repositorios ECR
for repo in users-api auth-api orders-api products-api; do
  aws ecr delete-repository --repository-name "$repo" --force --region "$AWS_REGION"
done

# 5. Eliminar grupos de logs en CloudWatch
for svc in users-api auth-api orders-api products-api; do
  aws logs delete-log-group --log-group-name "/ecs/$svc" --region "$AWS_REGION"
done
```
