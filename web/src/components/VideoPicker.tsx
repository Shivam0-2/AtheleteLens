import { FileVideo2, UploadCloud, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from './ui/Button'
import { SUPPORTED_VIDEO_ACCEPT, SUPPORTED_VIDEO_FORMATS_LABEL } from '../data/videoFiles'

interface VideoPickerProps {
  file: File | null
  onFileSelected: (file: File | null) => void
  disabled?: boolean
}

export function VideoPicker({ file, onFileSelected, disabled = false }: VideoPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function choose(next: File | null) {
    if (disabled) return
    if (inputRef.current) inputRef.current.value = ''
    onFileSelected(next)
  }

  return (
    <div
      className={`upload-zone setup-upload-zone ${dragging ? 'upload-dragging' : ''} ${file ? 'upload-has-file' : ''} ${disabled ? 'upload-disabled' : ''}`}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files.item(0)) }}
      aria-label="Assessment video file selection"
    >
      <input
        ref={inputRef}
        type="file"
        accept={SUPPORTED_VIDEO_ACCEPT}
        hidden
        disabled={disabled}
        onChange={(event) => choose(event.target.files?.item(0) ?? null)}
      />
      {file ? <div className="selected-file setup-selected-file">
        <div className="file-icon"><FileVideo2 size={20} aria-hidden="true" /></div>
        <div className="file-details"><strong title={file.name}>{file.name}</strong><span>{(file.size / (1024 * 1024)).toFixed(1)} MB · Ready to submit</span></div>
        <Button type="button" variant="ghost" size="sm" className="setup-remove-file" aria-label="Remove video" disabled={disabled} onClick={() => choose(null)}><X size={17} /></Button>
      </div> : <>
        <div className="upload-icon setup-upload-icon"><UploadCloud size={23} aria-hidden="true" /></div>
        <strong>Drop your video here</strong>
        <span>or choose a file from your device</span>
        <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>Browse videos</Button>
        <small>{SUPPORTED_VIDEO_FORMATS_LABEL} · Server upload limit applies</small>
      </>}
    </div>
  )
}
