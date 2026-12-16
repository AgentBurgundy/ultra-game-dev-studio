// The native host sets this before modules load. Web previews default to Windows.
declare global { interface Window { __STUDIO_OS__?: 'windows'|'macos'|'linux'; __STUDIO_LOCAL_REVISION__?:string|null; __STUDIO_TEAM_LAUNCH__?:boolean } }
export const platform = window.__STUDIO_OS__ ?? 'windows';
export const hostLabel = {windows:'Windows x64', macos:'macOS', linux:'Linux'}[platform];
export const folderExample = {windows:'C:\\Projects\\MyGame', macos:'/Users/alex/Games/MyGame', linux:'/home/alex/Games/MyGame'}[platform];
export const absoluteFolder = (p:string) => platform === 'windows'
  ? /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\')
  : p.startsWith('/');
export function folderKey(p:string) {
  return platform === 'windows'
    ? p.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()
    : p.replace(/\/+$/,'') || (p ? '/' : '');
}
