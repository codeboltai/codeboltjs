// Backport the sandbox task relay to the published CLI until it includes it.
const fs = require('node:fs');
const path = require('node:path');

function patchSandboxTaskSync(source) {
  if (source.includes('function relaySandboxTaskMessage(') && source.includes('const sandboxWorkspaceId = process.env.CODEBOLT_CLOUD_WORKSPACE_ID;')) return source;

  const socketExport = 'exports.pluginConnections = new Map();';
  const socketIndex = source.indexOf(socketExport);
  const moduleId = Array.from(source.slice(0, socketIndex).matchAll(/^\/\*\*\*\/ (\d+)$/gm)).at(-1)?.[1];
  if (!moduleId || source.split(socketExport).length !== 2) {
    throw new Error('CLI plugin socket layout changed; review sandbox sync compatibility before building');
  }

  const bootstrap = source.match(/const authToken = process\.env\.CODEBOLT_AUTH_TOKEN;\s+if \(authToken\) \{\s+const userId = await .+\.register\('cli-user'/)?.[0];
  const replacements = [
    ['function connectLocalChat(port) {', `const pendingSandboxTaskMessages = [];
function flushSandboxTaskMessages() {
    if (!pendingSandboxTaskMessages.length) return;
    const socket = __webpack_require__(${moduleId}).pluginConnections.get('cloud-plugin')?.socket;
    if (socket?.readyState !== 1) return;
    while (pendingSandboxTaskMessages.length) socket.send(pendingSandboxTaskMessages.shift());
}
function relaySandboxTaskMessage(message, id) {
    if (process.env.CODEBOLT_SANDBOX_SYNC_PLUGIN !== '1') return false;
    const payload = message.type === 'forward_to_agent' ? message.payload : message;
    if (payload?.type !== 'taskSync' && payload?.type !== 'issueSync') return false;
    const task = payload.data?.task ?? payload.data?.issue;
    if ((task?.runtimeId ?? task?.runtime_id ?? payload.runtimeId) !== id) return true;
    pendingSandboxTaskMessages.push(JSON.stringify(payload));
    if (pendingSandboxTaskMessages.length > 100) pendingSandboxTaskMessages.shift();
    flushSandboxTaskMessages();
    return true;
}
function connectLocalChat(port) {`],
    ['            heartbeat = setInterval(() => {\n                if (cloudSocket?.readyState', '            heartbeat = setInterval(() => {\n                flushSandboxTaskMessages();\n                if (cloudSocket?.readyState'],
    ['            sendToLocalChat(message);', '            if (relaySandboxTaskMessage(message, id)) return;\n            sendToLocalChat(message);'],
    ['function stopCloudRuntimeConnector() {\n    stopped = true;', 'function stopCloudRuntimeConnector() {\n    stopped = true;\n    pendingSandboxTaskMessages.length = 0;'],
    ['                ...projectIdentityEnv,', `                ...projectIdentityEnv,
                ...(process.env.CODEBOLT_SANDBOX_SYNC_PLUGIN === '1' && pluginId === 'cloud-plugin'
                    ? { CODEBOLT_PROJECT_PATH: (0, serverPaths_1.getProjectPath)() || undefined }
                    : {}),`],
    [bootstrap, bootstrap?.replace('process.env.CODEBOLT_AUTH_TOKEN;', `process.env.CODEBOLT_AUTH_TOKEN
            || (process.env.CODEBOLT_SANDBOX_SYNC_PLUGIN === '1'
                ? process.env.CODEBOLT_APP_TOKEN || process.env.APP_TOKEN
                : undefined);`)],
    ['resolveCloudWorkspaceEnv(userAppToken) {', `resolveCloudWorkspaceEnv(userAppToken) {
        const sandboxWorkspaceId = process.env.CODEBOLT_CLOUD_WORKSPACE_ID;
        if (process.env.CODEBOLT_SANDBOX_SYNC_PLUGIN === '1' && sandboxWorkspaceId) {
            const team = sandboxWorkspaceId.startsWith('team:');
            return {
                CODEBOLT_CLOUD_WORKSPACE_ID: sandboxWorkspaceId,
                CODEBOLT_CLOUD_WORKSPACE_TYPE: team ? 'team' : 'personal',
                ...(team ? { CODEBOLT_CLOUD_TEAM: sandboxWorkspaceId } : {}),
            };
        }`],
  ];
  for (const [before, after] of replacements) {
    if (!before || !after || source.split(before).length !== 2) throw new Error(`CLI sandbox sync layout changed near: ${before}`);
    source = source.replace(before, after);
  }
  return source;
}

if (require.main === module) {
  const filename = process.argv[2];
  if (!filename) throw new Error('Expected CLI bundle path');
  const original = fs.readFileSync(filename, 'utf8');
  const patched = patchSandboxTaskSync(original);
  if (patched !== original) fs.writeFileSync(filename, patched);
  // The E2B command process may not inherit the template build environment.
  const entrypoint = path.resolve(path.dirname(filename), '../bin/codebolt');
  const entry = fs.readFileSync(entrypoint, 'utf8');
  const flag = "process.env.CODEBOLT_SANDBOX_SYNC_PLUGIN ??= '1';";
  if (!entry.includes(flag)) {
    const shebang = '#!/usr/bin/env node\n';
    if (!entry.startsWith(shebang)) throw new Error('CLI entrypoint layout changed; review sandbox sync startup');
    fs.writeFileSync(entrypoint, `${shebang}${flag}\n${entry.slice(shebang.length)}`);
  }
  console.log('Verified sandbox task sync compatibility');
}

module.exports = { patchSandboxTaskSync };
