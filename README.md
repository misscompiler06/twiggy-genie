# 🌿 Twiggy Genie — AI-Powered Food Discovery & Ordering

**Discover food smarter. Order with AI.**

Twiggy Genie is an AI-powered food discovery and ordering platform that lets users find food through natural-language conversations. Instead of searching through multiple restaurant menus manually, users can simply describe what they want, and Genie helps them discover suitable food options.

## 🚀 Live Demo

**Live Website:** https://twiggy-genie-frontend-e7mo.onrender.com

**Backend API:** https://twiggy-genie-kx30.onrender.com

## ✨ Key Features

- **AI-Powered Food Discovery:** Search for food using natural-language prompts.
- **Smart Food Recommendations:** Find food based on preferences, budget and dietary requirements.
- **Restaurant & Menu Discovery:** Explore food items and view their restaurant details.
- **MCP Integration:** Connect AI capabilities with application tools through the Model Context Protocol.
- **Interactive AI Chat:** Communicate with Genie and see tool interactions.
- **Live Cart Panel:** View and manage selected food items.
- **Order Management:** Create orders and check simulated order statuses.
- **Multi-City Support:** Explore seeded restaurant and menu data across six cities.

## 🛠️ Tech Stack

**Frontend**
- React
- TypeScript
- Vite
- CSS

**Backend**
- Node.js
- Express.js
- SQLite

**AI & Integration**
- Model Context Protocol (MCP)
- AI SDK
- Google AI integration

**Deployment**
- Render

## 🏗️ Project Architecture

Twiggy Genie consists of three main components:

1. **Web Application:** Provides the user interface, AI chat experience and cart panel.
2. **Commerce API:** Handles restaurant data, menus, carts, orders and order-status simulation.
3. **MCP Server:** Exposes application capabilities as tools that AI assistants can interact with.

## 📁 Project Structure

```text
twiggy-genie/
│
├── web/          # Main frontend application
├── client/       # Additional frontend project
├── server/       # Backend and API
├── scripts/      # Project scripts
├── README.md
└── .gitignore
```

## 💻 Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/misscompiler06/twiggy-genie.git
cd twiggy-genie
```

### 2. Start the backend

```bash
cd server
npm install
npm start
```

Configure the required environment variables in the server's `.env` file before starting the backend.

### 3. Start the frontend

Open a new terminal:

```bash
cd web
npm install
npm run dev
```

Open the local URL shown by Vite (the development server is configured for port 5174).

## 🔐 Environment Variables

Configure the required backend environment variables locally. Keep API keys, authentication secrets and database credentials private.

Never commit your `.env` file or expose secret credentials in the repository.

## 🔮 Future Scope

- Improved personalized food recommendations.
- More restaurant and menu integrations.
- Enhanced order tracking.
- Expanded AI assistant capabilities.
- Production-ready payment and delivery integrations.

## 👩‍💻 Developer

**GitHub:** https://github.com/misscompiler06

## 📌 Note

Twiggy Genie is a project prototype. Order processing and status updates use simulated commerce flows rather than claiming real-world restaurant delivery or payment processing.
