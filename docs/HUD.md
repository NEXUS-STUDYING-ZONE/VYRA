# HUD (Souls-style) - what is real and how the combat system plugs in

Controls: move (joystick / WASD), **J** light attack, **K** heavy attack, **L** hold to guard, **X** dodge, **R** healing flask,
**T** lock on, **Space** jump, **Shift** run, **C** reset camera, **M** menu. Touch has a button for each.

Real today: stamina (run drains, attacks/dodge/jump cost, regen after a delay), dodge dash + cooldown ring, guard (slows movement,
absorbs 70% of `damage()` for stamina), healing flask (3 charges), lock-on to training dummies (`lockTargets`), death screen + respawn.

For the combat code (all on `window.VYRA`, state in `VYRA.stats`):
- `damage(n, {unblockable})`, `heal(n)` - health, guard-aware, triggers the red vignette and death at 0.
- `gainSouls(n)` - souls counter with "+n" popup. `boss(name, hp, max)` shows the boss bar, `boss(null)` hides it.
- Attacks dispatch `window` event `vyra:attack` with `{heavy, x, z, yaw}`; stamina and the slash arc are already handled.
- `lockTargets` is an array of `{x, z, y}`; push enemies there to make them lockable.
- Icons: game-icons.net, CC BY 3.0 (see CREDITS.md); regenerate with `node tools/gen-icons.mjs`.
