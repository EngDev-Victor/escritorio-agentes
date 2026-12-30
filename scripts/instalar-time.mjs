#!/usr/bin/env node
// Escritório de Agentes: instala os 15 funcionários (prompts e permissões) no OpenCode global.
// Assim cada cargo existe em QUALQUER pasta de projeto, sem mexer em outras configurações e sem custo.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await readFile(join(root, 'opencode.json'), 'utf8'));
const dir = join(homedir(), '.config', 'opencode', 'agents');
await mkdir(dir, { recursive: true });

let n = 0;
for (const [id, agent] of Object.entries(cfg.agents ?? {})) {
  const lines = [
    '---',
    `description: ${JSON.stringify(agent.description ?? id)}`,
    `mode: ${agent.mode ?? 'primary'}`,
  ];
  if (agent.color) lines.push(`color: ${JSON.stringify(agent.color)}`);
  if (agent.steps) lines.push(`steps: ${agent.steps}`);
  if (Array.isArray(agent.permissions)) {
    lines.push('permissions:');
    for (const p of agent.permissions) {
      lines.push(`  - action: ${JSON.stringify(p.action)}`);
      lines.push(`    resource: ${JSON.stringify(p.resource)}`);
      lines.push(`    effect: ${JSON.stringify(p.effect)}`);
    }
  }
  lines.push('---', '', agent.system ?? '', '');
  await writeFile(join(dir, `${id}.md`), lines.join('\n'), 'utf8');
  n += 1;
}
console.log(`Escritório de Agentes: ${n} funcionários prontos no OpenCode (todas as pastas).`);
