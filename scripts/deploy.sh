#!/usr/bin/env bash
# Build output of one app -> commit on top of branch deploy/<app> (Hostinger auto-deploys that branch).
# Usage: scripts/deploy.sh <site|hq|panel|bff>   (run after `pnpm build`, from the repo root)
# Rollback: revert or reset deploy/<app> to an earlier commit.
set -euo pipefail

app="$1"
remote="${DEPLOY_REMOTE:-origin}"
branch="deploy/$app"
root="$(pwd)"
out="$(mktemp -d)"
work="$(mktemp -d)/wt"
trap 'git -C "$root" worktree remove --force "$work" 2>/dev/null || true; git -C "$root" branch -D "tmp-$app" -q 2>/dev/null || true; rm -rf "$out"' EXIT

case "$app" in
  hq | panel)
    cp -a "apps/$app/dist/." "$out/"
    # Source maps go to Sentry (when there is a token) and never to the web server.
    if [ -n "${SENTRY_AUTH_TOKEN:-}" ]; then
      sentry() { npx --yes @sentry/cli@2.58.2 "$@"; }
      { sentry sourcemaps inject "$out" &&
        sentry sourcemaps upload --org cera-dijital --project "motivera-$app" \
          --release "${GITHUB_SHA:-$(git rev-parse HEAD)}" "$out"; } ||
        echo "warning: source maps not uploaded" >&2
    fi
    find "$out" -name '*.map' -delete
    ;;
  bff)
    cp apps/bff/dist/index.js apps/bff/dist/*.ttf "$out/"
    printf '{\n  "name": "motivera-bff",\n  "private": true,\n  "type": "module",\n  "scripts": { "start": "node index.js" }\n}\n' > "$out/package.json"
    ;;
  site)
    s=apps/site/.next/standalone
    # Hostinger drops node_modules and runs `npm install`, so runtime deps go in package.json instead.
    (cd "$s" && tar --exclude=node_modules -cf - .) | (cd "$out" && tar -xf -)
    cp -a apps/site/.next/static "$out/apps/site/.next/static"
    cp -a apps/site/public "$out/apps/site/public"
    # Standalone server; Hostinger runs `npm start` with no build step. Exact installed versions.
    (cd apps/site && node -e '
      const v = (p) => require(require.resolve(p + "/package.json")).version;
      const pkg = { name: "motivera-site", private: true,
        scripts: { start: "node apps/site/server.js" },
        dependencies: { next: v("next"), react: v("react"), "react-dom": v("react-dom") } };
      process.stdout.write(JSON.stringify(pkg, null, 2) + "\n");') > "$out/package.json"
    ;;
  *)
    echo "unknown app: $app" >&2
    exit 1
    ;;
esac

if git ls-remote --exit-code --heads "$remote" "$branch" >/dev/null; then
  git fetch -q --depth 1 "$remote" "$branch"
  git worktree add -q --detach "$work" FETCH_HEAD
else
  git worktree add -q --detach "$work"
  git -C "$work" checkout -q --orphan "tmp-$app"
  git -C "$work" rm -rfq .
fi

find "$work" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a "$out/." "$work/"
git -C "$work" add -A
if git -C "$work" diff --cached --quiet; then
  echo "deploy/$app: no changes"
  exit 0
fi
git -C "$work" -c user.name="github-actions[bot]" \
  -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit -qm "deploy($app): ${GITHUB_SHA:-$(git rev-parse HEAD)}"
git -C "$work" push -q "$remote" "HEAD:refs/heads/$branch"
echo "deploy/$app: pushed"
