
export {
  bridgeInstallFaces as bridgeWallpaperInstallFaces,
  getInstallFaces as getWallpaperInstallFaces,
  installPluginSpec,
  isInstallSpecValid,
  subscribeInstallFaces as subscribeWallpaperInstallFaces,
} from './plugin-install-faces.ts'

export type {
  FamilyPluginManagerService,
  InstallFaces as WallpaperInstallFaces,
  InstallOutcome,
  NativePluginManagerService,
  NativeRemoteResult,
  PluginNavigationService,
} from './plugin-install-faces.ts'
