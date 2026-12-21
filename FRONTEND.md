# NexCare frontend demo

This branch contains the React and TypeScript portal. All seeded records are fictional. Use the prefilled demo sign-in locally. It is a UI demonstration and must only be used with fictional records.

Run with Node.js 24.12 or newer and npm:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Use `npm run build` to type-check and build, and `npm run preview` to serve the result locally.

The frontend builds without cloud configuration or a detector. The optional AI views use a separate local FastAPI service. The Vite fall-event bridge accepts events from a separate detector process. Both integrations can be left offline when demonstrating the other workflows.
