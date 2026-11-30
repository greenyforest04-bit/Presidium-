# PRESIDIUM — ENGINEERING STATE

Updated: 2026-11-30 (Phase 1 batch)

## Completed
- Persistent runtime moved out of tmpfs (/tmp is volatile).
- Matrix DB backed up before migration.
- Single-command stack manager: scripts/presidium-stack.sh (start/stop/restart/status/health).
- Duplicate-process guard via PID files + port check.
- Verified restart of all three services (stop -> up -> health 200).

## Runtime paths
- Node 24.22.3: ~/.local/share/presidium/runtime/node/bin
- Tuwunel v2.1.0: ~/.local/share/presidium/runtime/tuwunel
- Matrix data: ~/.local/share/presidium/matrix/data
- Matrix config: ~/.local/share/presidium/matrix/tuwunel.toml (127.0.0.1:8008)
- Logs: ~/.local/state/presidium/logs/{matrix,api,web}.log
- PIDs: ~/.local/state/presidium/run/*.pid
- Backups: ~/.local/state/presidium/backups/ (Matrix DB tarball)
- Repo venv: .venv/bin/python (unchanged, Python 3.12)
- Env: .env.local (secrets, not committed)

## Services
- Matrix Tuwunel 8008 | FastAPI 8000 | Next.js 5173

## Verified tests
- status/health/stop/start cycle; duplicate start refused; ports freed on stop.

## Known issues
- First frontend start needs up to ~7 min compile on this hardware; health waits 420s.
- One transient api:000 during status check (recovered on health re-check).

## Pending (Phase 2+)
- Functional testing of auth/messenger/social/marketplace per directive.
- Optional: systemd --user units for boot persistence (not done; no reboot issued).

## Next exact action
- Confirm with owner before committing; then proceed to Phase 2 auth tests.