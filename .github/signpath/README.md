# Windows signing

Run **Windows signing** manually on `main` to test with the self-signed certificate.
This uses the `signpath-test` environment and the `windows-app` and `windows-installer`
configurations. It only creates workflow artifacts.

## Before the first signed release

1. In the SignPath project, add two custom artifact configurations. Use the slugs
   [windows-app-release](windows-app-release.xml) and
   [windows-installer-release](windows-installer-release.xml) and paste the corresponding XML.
   Both check the product name and the version supplied by the workflow.
2. Ask the Foundation to review the setup. Once it issues the production certificate,
   check that `release-signing` uses that certificate, requires trusted GitHub builds
   from this repository and requires maintainer approval. Confirm the release CI user
   can submit requests.
3. Create a GitHub environment named `signpath-release`. Restrict deployments to
   tags matching `v*`. Store the release CI token as the environment secret
   `SIGNPATH_API_TOKEN`. Set the environment variables `SIGNPATH_ORGANIZATION_ID`,
   `SIGNPATH_PROJECT_SLUG` and `SIGNPATH_RELEASE_THUMBPRINT`. Use the production
   certificate's SHA-1 thumbprint without spaces. Keep the existing Tauri updater keys.
4. Update the public signing policy when production signing begins.

## Publishing

Pushing a version tag starts **Release**. Check the commit, tag and version in SignPath
before approving each request, first the application and then the installer. Each request
can wait up to one hour. The workflow verifies both signatures and compares the packaged
app with the signed executable. Tauri signs the final installer for the updater.
Publication requires the Windows job to succeed. A manual run of **Release** only builds
artifacts, even when started from a tag.
