# Reimbursement Calculator

Estimates how much a substance-abuse or mental-health treatment facility receives from insurance per day and in total. It walks each billed day through the patient's deductible, then co-insurance up to the out-of-pocket maximum (OOP), then post-OOP payment.

**📄 How the logic works / handoff guide: [docs/CALCULATOR_LOGIC.md](docs/CALCULATOR_LOGIC.md)**

## Quick start

```bash
npm install
npm start                      # http://localhost:4200
npm test                       # unit tests (Vitest)
npm run e2e                    # browser tests (Playwright, port 4300)
E2E_PORT=4310 npm run e2e      # if port 4300 is taken
```

## Where things are

| Path | What |
|---|---|
| `src/app/calculator/reimbursement-engine.ts` | The calculation engine: one pure function, no framework code. **This is what to port.** |
| `src/app/calculator/examples.ts` | The 7 worked examples with expected daily payments (use them as test cases). |
| `src/app/calculator/reimbursement-engine.spec.ts` | Engine unit tests, including edge cases. |
| `src/app/calculator/reimbursement-calculator.*` | The Angular + PrimeNG form and results table. |
| `src/app/calculator/preset.ts` | Preset values (a stand-in for real VOB data) and the Level of Care list. |
| `e2e/` | Playwright tests that fill the form and check the results. |

Stack: Angular 21 (standalone, signals, zoneless) and PrimeNG 21.
