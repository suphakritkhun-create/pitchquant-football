# Recovery checklist (Hybrid Engine 2.0)
- [x] types/defaults/normalizeInput for recent-10, competition, rotation, unavailable
- [x] hybrid/elo.ts, form.ts, blend.ts, calibration.ts, walkforward.ts
- [x] analyse(inp, cfg, now, hybrid?) integration; INSUFFICIENT DATA tier
- [x] validateInput covers recent rows
- [x] tests/hybrid.test.ts (23 tests) + original 22
- [x] UI: recent-10 panels, competition, rotation/unavailable, Hybrid panel, model version badge, Validation comparison card
- [x] build + flow + overflow audit
- [ ] Real out-of-sample backtest (needs >= 30 real settled records from the user)
Run: `node --import tsx --test tests/*.test.ts` then `node scripts/build.mjs`.

# 3.0 checklist
- [x] teamdb.ts + Teams page + backup/restore
- [x] movement.ts + Results panel
- [x] firstHalf.ts + form fields + Results card + performance card
- [x] baccarat.ts + Baccarat page
- [x] tests: 80 passing; layouts 390/768/1280 checked
- [x] stats sync from last-10 rows; baccarat analysis engine
- [ ] real backtest (needs user's settled data)
