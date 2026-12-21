#!/usr/bin/env node
/**
 * Zero-new-dependency stdio JSON-RPC 2.0 MCP server for Simple Photo Editor.
 * Exposes strictly read-only / deterministic offline tools with bounded input size.
 */
import readline from 'node:readline';
import {
  exportXmpFromSettings,
  haversineKm,
  loadRepoData,
  reverseGeocodeOffline,
  validatePresetObject,
} from './cli.mjs';

const MAX_LINE_BYTES = 4 * 1024 * 1024;
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'list_presets',
    description: 'List filter presets bundled in Simple Photo Editor (optional substring query).',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_controls',
    description: 'List LightCraft develop controls (optional substring query).',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'validate_preset',
    description: 'Validate a preset JSON object against known develop control paths.',
    inputSchema: {
      type: 'object',
      properties: { preset: { type: 'object' } },
      required: ['preset'],
      additionalProperties: false,
    },
  },
  {
    name: 'export_xmp',
    description: 'Generate an Adobe Camera Raw XMP sidecar string from develop settings.',
    inputSchema: {
      type: 'object',
      properties: { settings: { type: 'object' } },
      required: ['settings'],
      additionalProperties: false,
    },
  },
  {
    name: 'distance_km',
    description: 'Compute great-circle Haversine distance in kilometers between two GPS points.',
    inputSchema: {
      type: 'object',
      properties: {
        lat1: { type: 'number' },
        lon1: { type: 'number' },
        lat2: { type: 'number' },
        lon2: { type: 'number' },
      },
      required: ['lat1', 'lon1', 'lat2', 'lon2'],
      additionalProperties: false,
    },
  },
  {
    name: 'reverse_geocode',
    description: 'Find the nearest major city offline for the given latitude and longitude.',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number' },
        lon: { type: 'number' },
      },
      required: ['lat', 'lon'],
      additionalProperties: false,
    },
  },
];

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function replyResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function callTool(name, args = {}) {
  const data = loadRepoData();
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw { code: -32602, message: 'Tool arguments must be an object.' };
  }
  switch (name) {
    case 'list_presets': {
      const q = typeof args.query === 'string' ? args.query.toLowerCase() : '';
      const hits = data.presets.tier1.filter(
        (p) => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q),
      );
      return {
        count: hits.length,
        presets: hits.map((p) => ({ id: p.id, name: p.name, category: p.category })),
      };
    }
    case 'list_controls': {
      const q = typeof args.query === 'string' ? args.query.toLowerCase() : '';
      const hits = data.controls.filter(
        (c) => !q || c.path.toLowerCase().includes(q) || c.label.toLowerCase().includes(q),
      );
      return { count: hits.length, controls: hits };
    }
    case 'validate_preset':
      if (!args.preset || typeof args.preset !== 'object') {
        throw { code: -32602, message: 'preset object is required.' };
      }
      return validatePresetObject(args.preset);
    case 'export_xmp':
      if (!args.settings || typeof args.settings !== 'object') {
        throw { code: -32602, message: 'settings object is required.' };
      }
      return { xmp: exportXmpFromSettings(args.settings) };
    case 'distance_km':
      return {
        distanceKm: haversineKm(
          { lat: Number(args.lat1), lon: Number(args.lon1) },
          { lat: Number(args.lat2), lon: Number(args.lon2) },
        ),
      };
    case 'reverse_geocode':
      return reverseGeocodeOffline(args.lat, args.lon);
    default:
      throw { code: -32602, message: `Unknown tool: ${String(name)}` };
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  if (Buffer.byteLength(trimmed, 'utf8') > MAX_LINE_BYTES) {
    replyError(null, -32600, 'Request exceeds 4 MB limit.');
    return;
  }
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    replyError(null, -32700, 'Parse error');
    return;
  }
  if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    replyError(req?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.');
    return;
  }
  // Ignore notifications (no id)
  if (req.id === undefined) return;
  const { id, method, params } = req;
  if (method === 'initialize') {
    replyResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'simple-photo-editor-mcp', version: '1.0.0' },
    });
  } else if (method === 'ping') {
    replyResult(id, {});
  } else if (method === 'tools/list') {
    replyResult(id, { tools: TOOLS });
  } else if (method === 'tools/call') {
    try {
      const payload = callTool(params?.name, params?.arguments);
      replyResult(id, {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        isError: false,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && 'message' in e) {
        replyError(id, e.code, String(e.message));
      } else {
        replyResult(id, {
          content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }],
          isError: true,
        });
      }
    }
  } else {
    replyError(id, -32601, `Method not found: ${method}`);
  }
});
