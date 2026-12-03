import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const file of ['publication.yml', 'released-pages.yml']) {
  const source = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const block = source.split('          script: |\n')[1].split('\n      - name: Deploy')[0];
  const script = block.split('\n').map(line => line.slice(12)).join('\n');
  const execute = new (Object.getPrototypeOf(async function () {}).constructor)('github', 'context', 'core', 'process', 'setTimeout', script);
  const artifact = { name: 'forge-pages-123-2', id: 456, expired: false };
  async function run(responses) {
    let calls = 0, failure;
    await execute({ rest: { actions: { async listWorkflowRunArtifacts(query) {
      assert.equal(query.run_id, 123);
      assert.equal(query.name, artifact.name);
      return { data: { artifacts: responses[Math.min(calls++, responses.length - 1)] } };
    } } } }, { repo: { owner: 'test', repo: 'test' }, runId: 123 }, {
      info() {}, setFailed(message) { failure = message; },
    }, { env: { PAGES_ARTIFACT_NAME: artifact.name, PAGES_ARTIFACT_ID: String(artifact.id) } }, resolve => resolve());
    return { calls, failure };
  }
  test(`${file}: upload and deployment share a unique name per run attempt`, () => {
    assert.match(source, /PAGES_ARTIFACT_NAME: forge-pages-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}/);
    assert.match(source, /name: \$\{\{ env.PAGES_ARTIFACT_NAME \}\}/);
    assert.match(source, /artifact_name: \$\{\{ env.PAGES_ARTIFACT_NAME \}\}/);
    assert.match(source, /actions: read/);
  });
  test(`${file}: waits through delayed visibility and ignores previous attempts`, async () => {
    assert.deepEqual(await run([[], [{ ...artifact, name: 'github-pages', id: 999 }], [artifact]]), { calls: 3, failure: undefined });
  });
  test(`${file}: rejects duplicate current artifacts`, async () => {
    assert.match((await run([[artifact, { ...artifact, id: 999 }]])).failure, /Multiple/);
  });
  test(`${file}: times out on wrong IDs, missing or expired uploads`, async () => {
    for (const response of [[], [{ ...artifact, id: 999 }], [{ ...artifact, expired: true }]]) {
      const result = await run([response]);
      assert.equal(result.calls, 12);
      assert.match(result.failure, /did not become discoverable/);
    }
  });
}
