import { getOctokit, context } from "@actions/github";
import * as core from "@actions/core";
import { Encrypter } from "age-encryption";
import { readFile, writeFile, readdir, mkdtemp } from "node:fs/promises";
import * as path from "node:path";

const { GITHUB_TOKEN, ENCRYPTION_PASSWORD } = process.env;
const TMPDIR = await mkdtemp("confirm-");

const github = getOctokit(GITHUB_TOKEN!);
const releases = await github.paginate(
  github.rest.repos.listReleases,
  context.repo,
);

const drafts = releases.filter((r) => r.draft);
if (drafts.length !== 1) {
  throw new Error(`Expected exactly one draft release, found ${drafts.length}`);
}
const draft = drafts[0];

const assets = await github.paginate(github.rest.repos.listReleaseAssets, {
  ...context.repo,
  release_id: draft.id,
});

const encrypter = new Encrypter();
encrypter.setPassphrase(ENCRYPTION_PASSWORD!);

for (const asset of assets) {
  const rsp = await fetch(asset.url, {
    headers: {
      authorization: `Bearer ${GITHUB_TOKEN}`,
      accept: "application/octet-stream",
    },
  });
  const encrypted = await encrypter.encrypt(rsp.body!);
  writeFile(`${TMPDIR}/${asset.name}`, encrypted);
}

const { data: release } = await github.rest.repos.createRelease({
  ...context.repo,
  tag_name: "test",
  name: "Title",
  body: "",
  draft: true,
});

for (const entry of await readdir(TMPDIR)) {
  const content = await readFile(`${TMPDIR}/${entry}`);
  core.info(`Uploading ${path.basename(entry)} (${content.length} bytes)`);
  await github.rest.repos.uploadReleaseAsset({
    ...context.repo,
    release_id: release.id,
    name: path.basename(entry),
    data: content as unknown as string,
    content,
    headers: {
      "content-type": "application/octet-stream",
    },
  });
}
