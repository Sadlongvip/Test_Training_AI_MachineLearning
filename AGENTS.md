# Repository Guidelines

## Project Structure

- `src/` contains the React dashboard. `src/App.tsx` coordinates views, `src/components/` holds UI components, `src/types/clinical.ts` defines shared data contracts, and `src/index.css` contains Tailwind styles.
- `server.ts` starts Express and serves the UI and `/api/*` routes. `server/` holds vital-sign evaluation, simulation, seed data, and persistence. The app writes runtime state to `data/clinical-state.json`.
- `public/assets/aistudio/` holds the data specification. `esp32_health_monitor/` contains the Arduino MQTT firmware and its setup guide. `server/mqtt.ts` connects to the optional broker.

## Build and Development

- `npm ci` installs dependencies from `package-lock.json`.
- `npm run dev` starts Express with Vite middleware at `http://localhost:3000`. Set `PORT` to override the default.
- `npm run lint` runs `tsc --noEmit` to check types. `npm run build` bundles the frontend into `dist/`.
- For Gemini evaluation, set `GEMINI_API_KEY` in a local `.env` using `.env.example` as a reference. The evaluator can run without a key. Keep API keys and firmware Wi-Fi and MQTT credentials out of commits.

## Coding Style and Naming

Match the surrounding TypeScript and TSX style with two-space indentation, single quotes, and semicolons. Use PascalCase for components and their files, such as `VitalTrendChart.tsx`, and camelCase for functions and variables. Preserve Vietnamese UI terminology and existing vital-sign keys such as `heart_rate_bpm`. When adding a metric, update the shared contract, evaluation rules, seed data, simulator, and affected UI together.

## Testing

The repository has no automated test runner or coverage target. Run the type check and build for web changes. For changes to readings or alerts, start the app, check `/api/health`, submit an abnormal reading in the IoT simulator, and verify the resulting alert. For firmware changes, compile in Arduino IDE and verify MQTT output with mock sensors using the firmware README. Runtime state and its migration backup are ignored by Git.

## Commits and Pull Requests

Use short, descriptive commit subjects. Recent history includes `feat:`, `feature:`, and `chore:` prefixes. In pull requests, summarize the change, list checks performed, link related issues when available, and include screenshots for visible UI changes.
