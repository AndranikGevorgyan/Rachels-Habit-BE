# Rachel's Habit Backend

A production-ready RESTful API backend for the Rachel's Habit application, built with Node.js, Express, TypeScript, PostgreSQL, and Redis. This codebase has undergone a rigorous pre-production audit and strict-typing implementation, ensuring maximum stability and adherence to SOLID design principles.

## 🚀 Tech Stack

- **Core**: Node.js, Express, TypeScript (Strict Mode)
- **Database**: PostgreSQL with Drizzle ORM
- **Architecture**: Service-Repository Pattern with Dependency Injection (DI)
- **Caching**: Redis
- **Validation**: Zod (Input validation) & ESLint (Code quality)
- **Infrastructure**: Docker & Docker Compose

## ✨ Features

- **Authentication & Authorization**: Secure JWT-based authentication with role-based access control (Admin, Customer, Warehouse, Driver, Distributor). Features Redis-backed token blacklisting for secure logouts.
- **Products & Inventory**: Manage retail products, wholesale items, dynamic categories, and real-time inventory tracking with reorder thresholds.
- **Order Management & Fulfillment**: Complete lifecycle tracking for both standard and distributor wholesale orders. Features a dedicated packing workflow (assigning packers/coolers, tracking loaded states) and recurring weekly subscriptions.
- **Data Exporting**: Admin endpoints support seamless CSV exporting of data (e.g., users, orders) using a customized `?export=csv` query parameter.
- **Payments & Invoicing**: Deep integration with Stripe (SWIFT bank transfers) and QuickBooks Online (automated invoice generation and syncing).
- **Notifications**: Scheduled cron-based notifications (SMS, Email, Push) triggered by highly configurable rules (e.g., reminding users about order cutoffs).
- **Robust Error Handling**: Centralized error management middleware ensuring safe, predictable JSON API responses.

## 🛠️ Getting Started

### Prerequisites
- Node.js (v20+)
- Docker and Docker Compose (recommended)

### 1. Environment Setup

Copy the example environment file and populate it with your credentials:
```bash
cp .env.example .env
```
*(The default values in `.env.example` will work perfectly for local development using Docker)*

### 2. Running with Docker (Recommended)

The easiest way to run the entire stack (Node.js App, PostgreSQL, and Redis) is via Docker Compose:

```bash
docker-compose up --build
```
The API will be available at `http://localhost:3000`.

### 3. Running Locally (Without Docker)

If you prefer to run the Node.js application locally for faster hot-reloading:

1. Start the PostgreSQL and Redis services in the background:
   ```bash
   docker-compose up -d db redis
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run database migrations and seed the database:
   ```bash
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
*(Note: To verify code health, you can run `npm run lint` and `npx tsc --noEmit`)*

## 🧪 Testing the API & Documentation

This project provides two primary ways to test and explore the API:

1. **Postman Collection:** A complete Postman collection is included in the root of the project: `postman_collection.json`. 
   - Open Postman and click **Import**.
   - Select the `postman_collection.json` file.
   - The collection includes a `{{baseUrl}}` variable and a `{{authToken}}` variable.
   
2. **OpenAPI Specification:** The project features a manual, highly-detailed OpenAPI specification.
   - You can view and edit the schema in `openapi.yaml`.
   - This can be imported into Swagger UI or any API documentation generator for a visual overview of all routes.

## 📁 Project Structure

```text
src/
├── api/          # Express route definitions
├── config/       # Environment and config variables
├── controllers/  # Request handlers (Thin HTTP layer)
├── db/           # Database connections (Postgres & Redis)
├── dtos/         # Zod schemas for input validation
├── entities/     # Drizzle ORM database schemas
├── middlewares/  # Express middlewares (Auth, Error Handling)
├── repositories/ # Database queries and data access layer
├── services/     # Core domain and business logic (Strictly Typed)
├── shared/       # Shared utilities, constants, and custom errors
├── utils/        # Utility helpers (e.g., CSV generation)
├── container.ts  # Centralized Dependency Injection (DI) Container
└── server.ts     # Application entry point
```
