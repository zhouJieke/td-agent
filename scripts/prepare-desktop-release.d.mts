export interface DesktopReleaseManifest {
  schemaVersion: number
  version: string
  publishedAt: string
  assets: { platform: string, arch: string, name: string, sha256: string }[]
}

export function prepareDesktopRelease(source: string, output: string, version: string, publishedAt?: string): Promise<DesktopReleaseManifest>
