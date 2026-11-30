export const SUPPORTED_VIDEO_EXTENSIONS = ['.avi', '.m4v', '.mkv', '.mov', '.mp4', '.webm'] as const

export const SUPPORTED_VIDEO_ACCEPT = SUPPORTED_VIDEO_EXTENSIONS.join(',')

export function isSupportedVideoFile(file: Pick<File, 'name'>): boolean {
  const suffix = file.name.toLowerCase().slice(file.name.lastIndexOf('.'))
  return (SUPPORTED_VIDEO_EXTENSIONS as readonly string[]).includes(suffix)
}

export const SUPPORTED_VIDEO_FORMATS_LABEL = 'MP4, MOV, AVI, MKV, M4V, or WebM'
