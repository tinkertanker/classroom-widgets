#!/usr/bin/env node

/**
 * Generate voice command types from shared JSON definition
 * This ensures frontend and backend stay in sync
 */

const fs = require('fs');
const path = require('path');
const { writeGeneratedFiles } = require('./writeGeneratedFiles.cjs');

const ROOT = path.join(__dirname, '..');
const OUTPUTS = {
  ts: 'packages/shared/constants/voiceCommandDefinitions.ts',
  js: 'packages/server/src/shared/constants/voiceCommandDefinitions.js'
};

// Read the shared definitions
const definitionsPath = path.join(ROOT, 'packages/shared/voiceCommandDefinitions.json');
const definitions = JSON.parse(fs.readFileSync(definitionsPath, 'utf8'));

// Generate TypeScript constants for frontend
function generateTypeScriptFile() {
  const widgets = definitions.widgets;

  let content = `// AUTO-GENERATED FILE - DO NOT EDIT
// Generated from packages/shared/voiceCommandDefinitions.json
// Run 'pnpm generate:voice-types' to regenerate

import { WidgetType } from '../types';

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

module.exports = {
  VOICE_WIDGET_DEFINITIONS,
  VOICE_ACTION_NAMES
};
`;

  return content;
}

const contents = {
  [OUTPUTS.ts]: generateTypeScriptFile(),
  [OUTPUTS.js]: generateJavaScriptFile()
};

writeGeneratedFiles(ROOT, contents, "Voice command definitions are out of date; run 'pnpm generate:voice-types'");
