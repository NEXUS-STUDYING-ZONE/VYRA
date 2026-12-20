/* Command-based undo / redo (same idea as the three.js editor: every command knows how to execute and undo itself,
   consecutive "updatable" commands on the same target are merged so a slider drag or a spinner burst is ONE step). */
export class Command {
  constructor(studio) {
    this.studio = studio;
    this.type = 'Command';
    this.name = 'Command';
    this.updatable = false;   // true -> may be merged into the previous command of the same type + key
    this.key = '';
  }
  execute() {}
  undo() {}
  update(_cmd) {}
  /** called when the command leaves both stacks for good: free GPU resources of objects that are no longer in the scene */
  dispose() {}
}

export class MultiCommand extends Command {
  constructor(studio, name, commands) {
    super(studio);
    this.type = 'Multi';
    this.name = name;
    this.commands = commands;
  }
  execute() { for (const c of this.commands) c.execute(); }
  undo() { for (let i = this.commands.length - 1; i >= 0; i--) this.commands[i].undo(); }
  dispose() { for (const c of this.commands) c.dispose(); }
}

export class History {
  constructor(studio, limit = 150, mergeMs = 600) {
    this.studio = studio;
    this.limit = limit;
    this.mergeMs = mergeMs;
    this.undos = [];
    this.redos = [];
    this.lastTime = 0;
  }
  execute(cmd) {
    const now = performance.now();
    const last = this.undos[this.undos.length - 1];
    if (cmd.updatable && last && last.updatable && last.type === cmd.type && last.key === cmd.key && now - this.lastTime < this.mergeMs) {
      last.update(cmd);
      last.execute();
    } else {
      cmd.execute();
      this.undos.push(cmd);
      while (this.undos.length > this.limit) this.undos.shift().dispose();
    }
    for (const c of this.redos.splice(0)) c.dispose();
    this.lastTime = now;
    this._changed(true);
    return cmd;
  }
  undo() {
    const c = this.undos.pop();
    if (!c) return false;
    c.undo();
    this.redos.push(c);
    this.lastTime = 0;
    this._changed(true);
    return true;
  }
  redo() {
    const c = this.redos.pop();
    if (!c) return false;
    c.execute();
    this.undos.push(c);
    this.lastTime = 0;
    this._changed(true);
    return true;
  }
  /** move through history until exactly `n` commands are applied */
  jumpTo(n) {
    while (this.undos.length > n && this.undo());
    while (this.undos.length < n && this.redo());
  }
  clear() {
    for (const c of [...this.undos, ...this.redos]) c.dispose();
    this.undos = [];
    this.redos = [];
    this.lastTime = 0;
    this._changed(false);
  }
  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }
  _changed(dirty) {
    this.studio.pruneSelection();
    this.studio.emit('historyChanged');
    this.studio.emit('sceneChanged');
    if (dirty) this.studio.markDirty();
  }
}
