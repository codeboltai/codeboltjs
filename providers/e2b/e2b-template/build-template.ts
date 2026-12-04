/**
 * E2B Template Builder.
 *
 * Builds a sandbox template with codebolt cli pre-installed from npm, so the
 * provider doesn't have to `npm install -g codebolt` on every cold start.
 * Bundle the CodeBolt cloud plugin for sandbox job and task sync. Build
 * plugins/cloud-plugin in the CodeBolt checkout first, or point
 * CODEBOLT_CLOUD_PLUGIN_DIR to a built package directory.
 *
 * node:22-trixie is required because @codebolt/narrative-linux-x64 (glibc
 * 2.35 after the ubuntu-22.04 build fix is still fine here) / historically
 * was linked against newer glibc; trixie is a safe modern base.
 *
 * Set CODEBOLT_CLI_ARCHIVE to an npm pack archive when testing unpublished CLI
 * changes. Use CODEBOLT_CLI_VERSION for a published CLI with the required APIs.
 *
 * Usage:
 *   npx tsx build-template.ts
 */

import { TemplateBase, Template, defaultBuildLogger } from 'e2b';
import { config } from 'dotenv';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tmpdir } from 'node:os';

config();

const CLI_VERSION = process.env.CODEBOLT_CLI_VERSION || '1.12.94';
const DESKTOP = process.env.E2B_TEMPLATE_DESKTOP === 'true';
const TEMPLATE_NAME = process.env.E2B_TEMPLATE_NAME || (DESKTOP ? 'codebolt-desktop-execution' : 'codebolt-remote-execution');
// Use a local npm archive when testing server changes before publishing a CLI.
const CLI_ARCHIVE = process.env.CODEBOLT_CLI_ARCHIVE ? path.resolve(process.env.CODEBOLT_CLI_ARCHIVE) : undefined;
const CLOUD_PLUGIN_DIR = process.env.CODEBOLT_CLOUD_PLUGIN_DIR
  ? path.resolve(process.env.CODEBOLT_CLOUD_PLUGIN_DIR)
  : path.resolve(__dirname, '../../../../CodeBolt/plugins/cloud-plugin');
const BUILD_MEMORY_MB = Number(process.env.E2B_TEMPLATE_BUILD_MEMORY_MB || 4096);

async function main() {
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(CLI_VERSION)) throw new Error('CODEBOLT_CLI_VERSION must be an exact version');
  console.log(`Building E2B ${DESKTOP ? 'desktop' : 'headless'} template with codebolt@${CLI_VERSION}...\n`);

  const verifyRuntime = 'const fs=require("fs");const code=fs.readFileSync(process.argv[1],"utf8");if(!code.includes("asyncTask.listResponse")||!code.includes("asyncTask.controlResponse"))throw new Error("CLI runtime lacks asyncTask API");if(!code.includes("providerApprovalReplyResponse"))throw new Error("CLI runtime lacks approval replies; set CODEBOLT_CLI_ARCHIVE to the rebuilt CLI package");console.log("Verified CLI asyncTask and approval APIs")';
  if (CLI_ARCHIVE && !fs.existsSync(CLI_ARCHIVE)) throw new Error('CODEBOLT_CLI_ARCHIVE was not found');
  const pluginFiles = ['package.json', 'dist/index.js'];
  for (const file of pluginFiles) {
    if (!fs.existsSync(path.join(CLOUD_PLUGIN_DIR, file))) {
      throw new Error(`Missing cloud-plugin ${file}; build the plugin or set CODEBOLT_CLOUD_PLUGIN_DIR`);
    }
  }

  const contextPath = fs.mkdtempSync(path.join(tmpdir(), 'codebolt-e2b-template-'));
  let buildInfo: Awaited<ReturnType<typeof Template.build>>;
  try {
    for (const file of ['provider-gateway-compat.cjs', 'sandbox-task-sync-compat.cjs']) {
      fs.copyFileSync(path.join(__dirname, file), path.join(contextPath, file));
    }
    fs.mkdirSync(path.join(contextPath, 'cloud-plugin', 'dist'), { recursive: true });
    for (const file of pluginFiles) {
      fs.copyFileSync(path.join(CLOUD_PLUGIN_DIR, file), path.join(contextPath, 'cloud-plugin', file));
    }

    const base = new TemplateBase({ fileContextPath: contextPath });
    let template = DESKTOP
      ? base.fromTemplate('desktop').aptInstall(['curl', 'git', 'unzip', 'jq', 'xz-utils'])
        .runCmd('curl -fsSL https://nodejs.org/dist/v22.20.0/node-v22.20.0-linux-x64.tar.xz -o /tmp/codebolt-node.tar.xz && tar -xJf /tmp/codebolt-node.tar.xz --strip-components=1 -C /usr/local && node --version', { user: 'root' })
      : base.fromImage('node:22-trixie').aptInstall(['curl', 'git', 'unzip', 'jq']);
    if (CLI_ARCHIVE) {
      fs.copyFileSync(CLI_ARCHIVE, path.join(contextPath, 'codebolt-local.tgz'));
      template = template.copy('codebolt-local.tgz', '/opt/codebolt-local.tgz', { user: 'root' });
    }
    template = template.runCmd(`ONNXRUNTIME_NODE_INSTALL=skip npm install -g ${CLI_ARCHIVE ? '/opt/codebolt-local.tgz' : `codebolt@${CLI_VERSION}`}`, { user: 'root' })
      .copy('provider-gateway-compat.cjs', '/opt/codebolt-provider-gateway-compat.cjs', { user: 'root' })
      .copy('sandbox-task-sync-compat.cjs', '/opt/codebolt-sandbox-task-sync-compat.cjs', { user: 'root' })
      .runCmd('node /opt/codebolt-provider-gateway-compat.cjs "$(npm root -g)/codebolt/dist/index.js"', { user: 'root' })
      .runCmd('node /opt/codebolt-sandbox-task-sync-compat.cjs "$(npm root -g)/codebolt/dist/index.js"', { user: 'root' })
      .runCmd(`node -e '${verifyRuntime}' "$(npm root -g)/codebolt/dist/index.js"`, { user: 'root' })
      .runCmd('install -d -o user /home/user/.codebolt/plugins/cloud-plugin/dist', { user: 'root' })
      .copy('cloud-plugin/package.json', '/home/user/.codebolt/plugins/cloud-plugin/package.json', { user: 'user' })
      .copy('cloud-plugin/dist/index.js', '/home/user/.codebolt/plugins/cloud-plugin/dist/index.js', { user: 'user' })
      .runCmd('node --check /home/user/.codebolt/plugins/cloud-plugin/dist/index.js');

    buildInfo = await Template.build(template, TEMPLATE_NAME, {
      cpuCount: 2,
      memoryMB: BUILD_MEMORY_MB,
      onBuildLogs: defaultBuildLogger(),
    });
  } finally {
    fs.rmSync(contextPath, { recursive: true, force: true });
  }

  console.log('\nTemplate built successfully!');
  console.log(`   Template ID: ${buildInfo.templateId}`);
  console.log(`   Build ID:    ${buildInfo.buildId}`);
  console.log(`   Name:        ${buildInfo.name}`);
  console.log('\nSet this in your config:');
  console.log(`   export ${DESKTOP ? 'E2B_DESKTOP_SANDBOX_TEMPLATE' : 'E2B_SANDBOX_TEMPLATE'}=${buildInfo.templateId}`);
  if (process.env.E2B_TEMPLATE_RESULT_PATH) {
    fs.writeFileSync(process.env.E2B_TEMPLATE_RESULT_PATH, JSON.stringify(buildInfo, null, 2));
  }
}

main().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
