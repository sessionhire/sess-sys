import { describe, expect, it } from 'vitest'
import { isFolderLink, linkLabel } from '../src/attachments.ts'

describe('what a document link is, from its address alone', () => {
  it('names Google Drive folders and files, and the Google editors', () => {
    expect(linkLabel('https://drive.google.com/drive/folders/1AbCdEf?usp=sharing')).toBe('Google Drive folder')
    expect(linkLabel('https://drive.google.com/drive/u/0/folders/1AbCdEf')).toBe('Google Drive folder')
    expect(linkLabel('https://drive.google.com/file/d/1AbCdEf/view?usp=sharing')).toBe('Google Drive file')
    expect(linkLabel('https://drive.google.com/open?id=1AbCdEf')).toBe('Google Drive')
    expect(linkLabel('https://docs.google.com/document/d/1AbCdEf/edit')).toBe('Google Doc')
    expect(linkLabel('https://docs.google.com/spreadsheets/d/1AbCdEf/edit')).toBe('Google Sheet')
    expect(linkLabel('https://docs.google.com/presentation/d/1AbCdEf/edit')).toBe('Google Slides')
  })
  it('names Dropbox, and says where anything else goes', () => {
    expect(linkLabel('https://www.dropbox.com/scl/fo/abc/xyz?dl=0')).toBe('Dropbox')
    expect(linkLabel('https://www.example.com/made-up/rider.pdf')).toBe('link to example.com')
  })
  it('knows a folder from a file', () => {
    expect(isFolderLink('https://drive.google.com/drive/folders/1AbCdEf')).toBe(true)
    expect(isFolderLink('https://www.dropbox.com/scl/fo/abc/xyz?dl=0')).toBe(true)
    expect(isFolderLink('https://www.dropbox.com/sh/abc/xyz?dl=0')).toBe(true)
    expect(isFolderLink('https://drive.google.com/file/d/1AbCdEf/view')).toBe(false)
    expect(isFolderLink('https://www.dropbox.com/scl/fi/abc/plot.pdf')).toBe(false)
    expect(isFolderLink('not a link')).toBe(false)
    expect(isFolderLink('https://notdropbox.com/sh/abc/xyz')).toBe(false)
  })
})
