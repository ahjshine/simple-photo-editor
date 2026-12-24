import type { EditState, ToolId } from '../types/editor';

export type CommandContext = {
  getPhotoMeta: () => { name: string; width: number; height: number; mimeType: string } | null;
  getEditState: () => EditState;
  listControls: () => Array<{
    path: string;
    label: string;
    group: string;
    min?: number;
    max?: number;
  }>;
  listPresets: () => Array<{ id: string; name: string; group: string }>;
  applyEdit: (
    patch: {
      adjust?: Record<string, number>;
      develop?: Record<string, unknown>;
      rotation?: 0 | 90 | 180 | 270;
      straighten?: number;
    },
    label: string,
  ) => void;
  setFilter: (id: string | null, intensity?: number) => void;
  setTool: (tool: ToolId) => void;
  setView: (view: { zoom?: 'fit' | number; sideBySide?: boolean; split?: boolean }) => void;
  undo: () => void;
  redo: () => void;
  reset: () => void;
};

export type CommandResult = {
  ok: boolean;
  command: string;
  data?: unknown;
  error?: string;
};

const VALID_TOOLS = new Set<ToolId>([
  'tone',
  'color',
  'detail',
  'optics',
  'mask',
  'repair',
  'versions',
  'crop',
  'adjust',
  'filters',
  'text',
]);

const VALID_ADJUST_KEYS = new Set([
  'exposure',
  'brightness',
  'contrast',
  'highlights',
  'shadows',
  'saturation',
  'warmth',
  'tint',
  'sharpness',
  'whites',
  'blacks',
  'vibrance',
  'texture',
  'clarity',
  'dehaze',
  'grain',
  'blur',
  'aperture',
  'focusX',
  'focusY',
  'focusSize',
  'vignette',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);

export const COMMAND_DOCS = [
  { name: 'command.list', description: 'List available JSONL control commands.' },
  {
    name: 'control.list',
    description: 'List develop control definitions (optional query filter).',
  },
  { name: 'preset.list', description: 'List built-in LightCraft presets.' },
  { name: 'photo.get', description: 'Inspect currently open photo dimensions and MIME type.' },
  { name: 'edit.get', description: 'Return the current EditState snapshot.' },
  { name: 'edit.set', description: 'Apply validated adjust/develop/rotation/straighten patches.' },
  {
    name: 'filter.set',
    description: 'Select or clear a catalogue filter by id and optional intensity (0-100).',
  },
  { name: 'tool.set', description: 'Switch the active editor panel.' },
  { name: 'view.set', description: 'Set zoom ("fit" or 0.1-8), sideBySide, or split preview.' },
  { name: 'history.undo', description: 'Undo the last committed edit.' },
  { name: 'history.redo', description: 'Redo the next undone edit.' },
  { name: 'history.reset', description: 'Reset all edits on the active photo.' },
] as const;

export function listCommands() {
  return [...COMMAND_DOCS];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function hasUnsafeKey(obj: Record<string, unknown>): string | null {
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(k)) return k;
  }
  return null;
}

export function executeCommand(
  command: string,
  params: unknown,
  ctx: CommandContext,
): CommandResult {
  if (typeof command !== 'string' || !command.trim()) {
    return { ok: false, command: String(command ?? ''), error: 'Missing command name.' };
  }
  const args = params === undefined ? {} : params;
  if (!isPlainObject(args)) {
    return { ok: false, command, error: 'Command params must be a JSON object.' };
  }
  const badArg = hasUnsafeKey(args);
  if (badArg) {
    return { ok: false, command, error: `Disallowed parameter key: ${badArg}` };
  }

  switch (command) {
    case 'command.list':
      return { ok: true, command, data: listCommands() };
    case 'control.list': {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const rows = ctx
        .listControls()
        .filter(
          (c) =>
            !q ||
            c.path.toLowerCase().includes(q) ||
            c.label.toLowerCase().includes(q) ||
            c.group.toLowerCase().includes(q),
        );
      return { ok: true, command, data: rows };
    }
    case 'preset.list': {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const rows = ctx
        .listPresets()
        .filter(
          (p) =>
            !q ||
            p.id.toLowerCase().includes(q) ||
            p.name.toLowerCase().includes(q) ||
            p.group.toLowerCase().includes(q),
        );
      return { ok: true, command, data: rows };
    }
    case 'photo.get':
      return { ok: true, command, data: ctx.getPhotoMeta() };
    case 'edit.get':
      return { ok: true, command, data: ctx.getEditState() };
    case 'edit.set': {
      if (!ctx.getPhotoMeta()) {
        return { ok: false, command, error: 'Open a photo before calling edit.set.' };
      }
      const patch: Parameters<CommandContext['applyEdit']>[0] = {};
      if (args.adjust !== undefined) {
        if (!isPlainObject(args.adjust)) {
          return { ok: false, command, error: 'adjust must be an object.' };
        }
        const bad = hasUnsafeKey(args.adjust);
        if (bad) return { ok: false, command, error: `Disallowed adjust key: ${bad}` };
        const clean: Record<string, number> = {};
        for (const [k, v] of Object.entries(args.adjust)) {
          if (!VALID_ADJUST_KEYS.has(k))
            return { ok: false, command, error: `Unknown adjust key: ${k}` };
          if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 200) {
            return { ok: false, command, error: `Invalid adjust value for ${k}` };
          }
          clean[k] = v;
        }
        patch.adjust = clean;
      }
      if (args.develop !== undefined) {
        if (!isPlainObject(args.develop)) {
          return { ok: false, command, error: 'develop must be an object.' };
        }
        const bad = hasUnsafeKey(args.develop);
        if (bad) return { ok: false, command, error: `Disallowed develop key: ${bad}` };
        const allowed = new Set(ctx.listControls().map((c) => c.path));
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(args.develop)) {
          if (!allowed.has(k) || !/^[a-z0-9_.]+$/i.test(k)) {
            return { ok: false, command, error: `Unknown develop control: ${k}` };
          }
          if (typeof v === 'number' && !Number.isFinite(v)) {
            return { ok: false, command, error: `Non-finite value for ${k}` };
          }
          if (typeof v !== 'number' && typeof v !== 'string' && typeof v !== 'boolean') {
            return { ok: false, command, error: `Unsupported value type for ${k}` };
          }
          clean[k] = v;
        }
        patch.develop = clean;
      }
      if (args.rotation !== undefined) {
        if (![0, 90, 180, 270].includes(Number(args.rotation))) {
          return { ok: false, command, error: 'rotation must be 0, 90, 180, or 270.' };
        }
        patch.rotation = Number(args.rotation) as 0 | 90 | 180 | 270;
      }
      if (args.straighten !== undefined) {
        if (
          typeof args.straighten !== 'number' ||
          !Number.isFinite(args.straighten) ||
          Math.abs(args.straighten) > 45
        ) {
          return { ok: false, command, error: 'straighten must be between -45 and 45.' };
        }
        patch.straighten = args.straighten;
      }
      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim().slice(0, 60)
          : 'JSONL edit';
      ctx.applyEdit(patch, label);
      return { ok: true, command, data: { applied: Object.keys(patch) } };
    }
    case 'filter.set': {
      if (!ctx.getPhotoMeta()) {
        return { ok: false, command, error: 'Open a photo before calling filter.set.' };
      }
      if (args.id === null || args.id === '') {
        ctx.setFilter(null);
        return { ok: true, command, data: { id: null } };
      }
      if (typeof args.id !== 'string' || !/^[a-z0-9-]+$/i.test(args.id)) {
        return { ok: false, command, error: 'Invalid filter id.' };
      }
      const intensity = args.intensity === undefined ? 100 : Number(args.intensity);
      if (!Number.isFinite(intensity) || intensity < 0 || intensity > 100) {
        return { ok: false, command, error: 'intensity must be 0..100.' };
      }
      ctx.setFilter(args.id, intensity);
      return { ok: true, command, data: { id: args.id, intensity } };
    }
    case 'tool.set': {
      if (typeof args.tool !== 'string' || !VALID_TOOLS.has(args.tool as ToolId)) {
        return { ok: false, command, error: `Unknown tool: ${String(args.tool ?? '')}` };
      }
      ctx.setTool(args.tool as ToolId);
      return { ok: true, command, data: { tool: args.tool } };
    }
    case 'view.set': {
      const patch: Parameters<CommandContext['setView']>[0] = {};
      if (args.zoom !== undefined) {
        if (args.zoom === 'fit') patch.zoom = 'fit';
        else if (
          typeof args.zoom === 'number' &&
          Number.isFinite(args.zoom) &&
          args.zoom >= 0.1 &&
          args.zoom <= 8
        ) {
          patch.zoom = args.zoom;
        } else {
          return { ok: false, command, error: 'zoom must be "fit" or a number between 0.1 and 8.' };
        }
      }
      if (args.sideBySide !== undefined) {
        if (typeof args.sideBySide !== 'boolean')
          return { ok: false, command, error: 'sideBySide must be boolean.' };
        patch.sideBySide = args.sideBySide;
      }
      if (args.split !== undefined) {
        if (typeof args.split !== 'boolean')
          return { ok: false, command, error: 'split must be boolean.' };
        patch.split = args.split;
      }
      ctx.setView(patch);
      return { ok: true, command, data: patch };
    }
    case 'history.undo':
      ctx.undo();
      return { ok: true, command };
    case 'history.redo':
      ctx.redo();
      return { ok: true, command };
    case 'history.reset':
      ctx.reset();
      return { ok: true, command };
    default:
      return { ok: false, command, error: `Unknown command: ${command}` };
  }
}

export function runJsonlBatch(input: string, ctx: CommandContext): CommandResult[] {
  const lines = input.split(/\r?\n/);
  const results: CommandResult[] = [];
  for (let i = 0; i < lines.length && results.length < 200; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (!isPlainObject(parsed)) {
        results.push({ ok: false, command: `line:${i + 1}`, error: 'Line must be a JSON object.' });
        continue;
      }
      const cmd =
        typeof parsed.cmd === 'string'
          ? parsed.cmd
          : typeof parsed.command === 'string'
            ? parsed.command
            : '';
      results.push(executeCommand(cmd, parsed.params, ctx));
    } catch (e) {
      results.push({
        ok: false,
        command: `line:${i + 1}`,
        error: e instanceof Error ? `Invalid JSON: ${e.message}` : 'Invalid JSON.',
      });
    }
  }
  return results;
}
