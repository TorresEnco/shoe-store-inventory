# Shoe Store Inventory System

Full-stack inventory control application built with:
- **Backend:** Java, Spring Boot (Hexagonal Architecture)
- **Database:** PostgreSQL
- **Frontend:** React + Vite

See [database setup and external configuration](docs/rup/despliegue/DESPLIEGUE.md) before starting the backend.

For local startup, copy `backend/config/application.properties.example` to `backend/config/application.properties` and fill in your PostgreSQL connection. The local file is ignored by Git. Run `.\mvnw.cmd spring-boot:run` in PowerShell or `./mvnw spring-boot:run` in Git Bash from `backend/`, and `npm run dev` from `frontend/` in a separate terminal. The first Maven run may download dependencies. See the [Windows startup instructions](docs/rup/despliegue/DESPLIEGUE.md#arranque-local-en-windows).
