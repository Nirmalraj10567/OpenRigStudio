import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { defineMcpPlugin, jsonToolResult, objectArguments } from '../plugin-api.mjs';
import { nativeRender } from '../native-renderer.mjs';

const EXPORTS_DIRECTORY = 'exports';

function publicBaseUrl() {
  return (process.env.CHARACTER_STUDIO_MCP_PUBLIC_URL || '').trim().replace(/\/+$/, '');
}

async function publishArtifact(context, output) {
  const base = publicBaseUrl();
  if (!base) return {};
  const relativePath = relative(context.workspaceRoot, output);
  if (!relativePath || relativePath.startsWith('..')) return {};
  const exportsRoot = join(context.workspaceRoot, EXPORTS_DIRECTORY);
  const target = join(exportsRoot, basename(output));
  if (target !== output) {
    await mkdir(exportsRoot, { recursive: true });
    await copyFile(output, target);
  }
  return { publishedPath: target, url: `${base}/${encodeURIComponent(basename(output))}` };
}

async function render(args, context, kind) {
  const input = objectArguments(args);
  const source = context.resolvePath(input.path), output = context.resolvePath(input.outputPath);
  const format = kind === 'frame' ? 'png' : input.format ?? 'mp4';
  if (!['png', 'mp4', 'webm'].includes(format) || !output.toLowerCase().endsWith(`.${format}`) || source === output) throw new Error('Output extension must match the render format and differ from the source');
  if (kind === 'video' && !['mp4', 'webm'].includes(format)) throw new Error('Video format must be mp4 or webm');
  if (await context.exists(output) && input.overwrite !== true) throw new Error('Output exists; pass overwrite: true to replace it');
  const project = JSON.parse(await readFile(source, 'utf8'));
  const frame = input.frame ?? project.timeline?.currentFrame ?? 0;
  if (kind === 'frame' && (!Number.isFinite(frame) || frame < project.timeline?.startFrame || frame > project.timeline?.endFrame)) throw new Error('Frame must be inside the project timeline');
  const result = await nativeRender(project, { kind, frame, format });
  await writeFile(output, Buffer.from(result.data, 'base64'), { flag: input.overwrite === true ? 'w' : 'wx' });
  return jsonToolResult({ output, bytes: result.size, renderer: 'Character Studio native Canvas/SVG/WebCodecs', ...(await publishArtifact(context, output)), ...result.metadata });
}
async function renderTimeline(args, context) {
  const input = objectArguments(args);
  const source = context.resolvePath(input.path), output = context.resolvePath(input.outputPath);
  if (!output.toLowerCase().endsWith('.png') || source === output) throw new Error('Timeline preview output must be a different .png file');
  if (await context.exists(output) && input.overwrite !== true) throw new Error('Output exists; pass overwrite: true to replace it');
  const project = JSON.parse(await readFile(source, 'utf8'));
  const start = project.timeline?.startFrame ?? 0, end = project.timeline?.endFrame ?? 0;
  const samples = Math.max(2, Math.min(24, Math.round(input.samples ?? 6)));
  const frames = Array.isArray(input.frames) && input.frames.length ? input.frames.map(Number) : Array.from({ length: samples }, (_, index) => Math.round(start + (end - start) * index / (samples - 1)));
  if (frames.some(frame => !Number.isFinite(frame) || frame < start || frame > end)) throw new Error('Timeline preview frames must stay inside the project timeline');
  const columns = Math.max(1, Math.min(6, Math.round(input.columns ?? 3)));
  const cellWidth = Math.max(240, Math.min(800, Math.round(input.cellWidth ?? 420)));
  const result = await nativeRender(project, { kind: 'timeline', frames, columns, cellWidth });
  await writeFile(output, Buffer.from(result.data, 'base64'), { flag: input.overwrite === true ? 'w' : 'wx' });
  return jsonToolResult({ output, bytes: result.size, renderer: 'Character Studio native Canvas/SVG/WebCodecs', ...(await publishArtifact(context, output)), ...result.metadata });
}

async function listExports(args, context) {
  const input = objectArguments(args);
  const base = publicBaseUrl();
  const exportsRoot = join(context.workspaceRoot, EXPORTS_DIRECTORY);
  if (!await context.exists(exportsRoot)) return jsonToolResult({ exports: [], directory: exportsRoot, baseUrl: base || null });
  const entries = await readdir(exportsRoot, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = join(exportsRoot, entry.name);
    const info = await stat(absolute);
    files.push({ name: entry.name, bytes: info.size, modified: info.mtime.toISOString(), path: absolute, url: base ? `${base}/${encodeURIComponent(entry.name)}` : null });
  }
  files.sort((left, right) => right.modified.localeCompare(left.modified));
  return jsonToolResult({ exports: files, directory: exportsRoot, baseUrl: base || null });
}
const common = { path: { type: 'string', description: 'Editable project JSON path.' }, outputPath: { type: 'string', description: 'Output file path inside the workspace.' }, overwrite: { type: 'boolean', default: false } };
export default defineMcpPlugin({ id: 'character-studio-native-render-tools', version: '1.0.0', tools: [
  { name: 'preview_project_frame', description: 'Export a PNG frame through the native Character Studio engine using installed Chrome. Source JSON and editor state remain unchanged.', inputSchema: { type: 'object', properties: { ...common, frame: { type: 'number', minimum: 0 } }, required: ['path', 'outputPath', 'frame'] }, execute: (args, context) => render(args, context, 'frame') },
  { name: 'preview_project_timeline', description: 'Sample the native editable animation timeline and export a labeled PNG contact sheet showing the scenes at selected frames.', inputSchema: { type: 'object', properties: { ...common, frames: { type: 'array', items: { type: 'number' }, description: 'Optional exact timeline frames.' }, samples: { type: 'integer', minimum: 2, maximum: 24, default: 6 }, columns: { type: 'integer', minimum: 1, maximum: 6, default: 3 }, cellWidth: { type: 'integer', minimum: 240, maximum: 800, default: 420 } }, required: ['path', 'outputPath'] }, execute: (args, context) => renderTimeline(args, context) },
  { name: 'render_project_video', description: 'Render the editable animation with the project’s own renderProjectVideo/Canvas/SVG/WebCodecs pipeline to MP4 or WebM. Requires installed Chrome via CHARACTER_STUDIO_CHROME_PATH; no animation automation library.', inputSchema: { type: 'object', properties: { ...common, format: { type: 'string', enum: ['mp4', 'webm'], default: 'mp4' } }, required: ['path', 'outputPath'] }, execute: (args, context) => render(args, context, 'video') },
  { name: 'list_exports', description: 'List published render artifacts with their public HTTPS download URLs so an agent can fetch a rendered video, PNG, or contact sheet.', inputSchema: { type: 'object', properties: {} }, execute: (args, context) => listExports(args, context) },
] });
