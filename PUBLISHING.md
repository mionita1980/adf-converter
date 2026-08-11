# Publishing to NPM

```bash
npm test
npm pack --dry-run

npm pack
cd /tmp && mkdir t && cd t && npm init -y
npm install /path/to/adf-converter-0.1.0.tgz
echo '# Hello **world**' | ./node_modules/.bin/adfconv --compact

npm login
npm whoami
npm config get registry

#create `.npmrc` file with contents:
#//registry.npmjs.org/:_authToken=npm_XXXXXXXXXXXXXXXXXXXXXX

npm publish
npm publish --dry-run
npm publish --access public
npm publish --provenance --access public

npm view adf-converter
npx adf-converter --version
echo '# It works' | npx adf-converter
```

Then check the page at `https://www.npmjs.com/package/adf-converter`.

---

## Releasing Updates

```bash
npm version patch    # 1.0.0 -> 1.0.1   bug fixes
npm version minor    # 1.0.0 -> 1.1.0   new backward-compatible features
npm version major    # 1.0.0 -> 2.0.0   breaking changes
npm publish
git push --follow-tags
```

For pre-releases, use a dist-tag so `npm install adf-converter` doesn't pick it up:

```bash
npm version prerelease --preid=beta      # 1.0.0 -> 1.0.1-beta.0
npm publish --tag beta                   # installed via adf-converter@beta
npm dist-tag add adf-converter@1.0.1 latest # promote when ready
```

## Unpublishing

You can only unpublish within 72 hours of publishing, and only if nothing depends on it:

```bash
npm unpublish adf-converter@1.0.0
```

After that window, the correct move is to deprecate — the package stays installable but warns users:

```bash
npm deprecate adf-converter@1.0.0 "Broken build, use 1.0.1"
```
