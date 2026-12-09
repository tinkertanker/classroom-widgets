#!/usr/bin/env node

/**
 * Generate voice command types from shared JSON definition
 * This ensures frontend and backend stay in sync
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUTPUTS = {
  ts: 'packages/shared/constants/voiceCommandDefinitions.ts',
  js: 'packages/server/src/shared/constants/voiceCommandDefinitions.js'
};

// Read the shared definitions
const definitionsPath = path.join(ROOT, 'packages/shared/voiceCommandDefinitions.json');
const definitions = JSON.parse(fs.readFileSync(definitionsPath, 'utf8'));
const check = process.argv.includes('--check');

if (!check) {
  console.log('📖 Reading voice command definitions...');
  console.log(`   Version: ${definitions.version}`);
  console.log(`   Widgets: ${Object.keys(definitions.widgets).length}`);
}

// Generate TypeScript constants for frontend
function generateTypeScriptFile() {
  const widgets = definitions.widgets;

  let content = `// AUTO-GENERATED FILE - DO NOT EDIT
// Generated from packages/shared/voiceCommandDefinitions.json
// Run 'pnpm generate:voice-types' to regenerate

/**
 * Voice Command Widget Definitions
 * This file is auto-generated to ensure consistency between frontend and backend
 */

import { WidgetType } from '../types';

export interface WidgetDefinition {
  displayName: string;
  targetName: string;
  widgetType: string;
  aliases?: string[];
  actions: ActionDefinition[];
}

export interface ActionDefinition {
  name: string;
  description: string;
  parameters?: Record<string, ParameterDefinition>;
}

export interface ParameterDefinition {
  type: string;
  description: string;
  default?: any;
  enum?: string[];
}

/**
 * All widget definitions from shared config
 */
export const VOICE_WIDGET_DEFINITIONS: Record<string, WidgetDefinition> = ${JSON.stringify(widgets, null, 2)};

/**
 * Widget target name to WidgetType mapping
 * Use this for executeLaunchWidget
 */
export const VOICE_WIDGET_TARGET_MAP: Record<string, WidgetType> = {
`;

  // Add target mappings
  for (const [key, widget] of Object.entries(widgets)) {
    content += `  '${widget.targetName.toLowerCase()}': WidgetType.${widget.widgetType},\n`;

    // Add aliases
    if (widget.aliases) {
      for (const alias of widget.aliases) {
        content += `  '${alias.toLowerCase()}': WidgetType.${widget.widgetType},\n`;
      }
    }
  }

  content += `};

/**
 * All valid action names
 */
export const VOICE_ACTION_NAMES = [
`;

  // Collect all actions
  const allActions = new Set();
  for (const widget of Object.values(widgets)) {
    for (const action of widget.actions) {
      allActions.add(action.name);
    }
  }
  for (const action of definitions.genericActions || []) {
    allActions.add(action.name);
  }

  for (const action of Array.from(allActions).sort()) {
    content += `  '${action}',\n`;
  }

  content += `] as const;

export type VoiceActionName = typeof VOICE_ACTION_NAMES[number];
`;

  return content;
}

// Generate JavaScript constants for backend
function generateJavaScriptFile() {
  const widgets = definitions.widgets;

  let content = `// AUTO-GENERATED FILE - DO NOT EDIT
// Generated from packages/shared/voiceCommandDefinitions.json
// Run 'pnpm generate:voice-types' to regenerate

/**
 * Voice Command Widget Definitions
 * This file is auto-generated to ensure consistency between frontend and backend
 */

/**
 * All widget definitions from shared config
 */
const VOICE_WIDGET_DEFINITIONS = ${JSON.stringify(widgets, null, 2)};

/**
 * Widget target name to WidgetType mapping
 */
const VOICE_WIDGET_TARGET_MAP = {
`;

  // Add target mappings
  for (const [key, widget] of Object.entries(widgets)) {
    content += `  '${widget.targetName.toLowerCase()}': '${widget.widgetType}',\n`;

    // Add aliases
    if (widget.aliases) {
      for (const alias of widget.aliases) {
        content += `  '${alias.toLowerCase()}': '${widget.widgetType}',\n`;
      }
    }
  }

  content += `};

/**
 * All valid action names
 */
const VOICE_ACTION_NAMES = [
`;

  // Collect all actions
  const allActions = new Set();
  for (const widget of Object.values(widgets)) {
    for (const action of widget.actions) {
      allActions.add(action.name);
    }
  }
  for (const action of definitions.genericActions || []) {
    allActions.add(action.name);
  }

  for (const action of Array.from(allActions).sort()) {
    content += `  '${action}',\n`;
  }

  content += `];

/**
 * Generate Ollama system prompt documentation from definitions
 */
function generateOllamaWidgetDocs() {
  let docs = '';

  for (const [key, widget] of Object.entries(VOICE_WIDGET_DEFINITIONS)) {
    docs += \`**\${widget.displayName.toUpperCase()} WIDGET:**\\n\`;

    for (const action of widget.actions) {
      docs += \`- \${action.name}\`;

      if (action.parameters) {
        const params = Object.entries(action.parameters).map(([name, param]) => {
          if (param.enum) {
            return \`\${name}: "\${param.enum.join('"|"')}"\`;
          }
          return \`\${name}: \${param.type}\`;
        }).join(', ');
        docs += \`: { \${params} }\`;
      }

      docs += \`\\n  Examples: \${action.description}\\n\`;
    }

    docs += '\\n';
  }

  // Add valid target list
  const targets = Object.values(VOICE_WIDGET_DEFINITIONS).map(w => \`"\${w.targetName}"\`);
  docs += \`**Valid LAUNCH_WIDGET targets (use camelCase):**\\n\`;
  docs += targets.join(', ') + '\\n';

  return docs;
}

module.exports = {
  VOICE_WIDGET_DEFINITIONS,
  VOICE_WIDGET_TARGET_MAP,
  VOICE_ACTION_NAMES,
  generateOllamaWidgetDocs
};
`;

  return content;
}

const contents = {
  [OUTPUTS.ts]: generateTypeScriptFile(),
  [OUTPUTS.js]: generateJavaScriptFile()
};

const stale = [];
for (const [relative, content] of Object.entries(contents)) {
  const file = path.join(ROOT, relative);
  // A Windows checkout with core.autocrlf turns LF into CRLF; that is not a change.
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
  if (current === content) continue;
  if (check) {
    stale.push(relative);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    console.log(`Wrote ${relative}`);
  }
}

if (stale.length > 0) {
  console.error(`Voice command definitions are out of date; run 'pnpm generate:voice-types':\n  ${stale.join('\n  ')}`);
  process.exit(1);
}

if (!check) {
  console.log('\n✨ Voice command types generated successfully!');
  console.log(`   Frontend: ${OUTPUTS.ts}`);
  console.log(`   Backend:  ${OUTPUTS.js}`);
}
