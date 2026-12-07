import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { createDownloadFolder, getFileName, sanitizeFilename } from '../file.js';
import { app } from '../../config/index.js';
import os from 'os';

describe('file.js utilities', () => {
  describe('createDownloadFolder', () => {
    it('should create folder structure correctly', () => {
      const testFolderName = 'test-folder';
      const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoti3-downloads-'));
      const previous = process.env.DOWNLOADS_DIR;
      process.env.DOWNLOADS_DIR = baseDir;
      const expectedPath = path.join(app.getDownloadsDir(), testFolderName);

      try {
        createDownloadFolder(testFolderName);
        assert.strictEqual(expectedPath, path.join(baseDir, testFolderName));

        assert.ok(fs.existsSync(expectedPath), 'Folder should be created');
        assert.ok(fs.statSync(expectedPath).isDirectory(), 'Created path should be a directory');
      } finally {
        if (previous === undefined) delete process.env.DOWNLOADS_DIR;
        else process.env.DOWNLOADS_DIR = previous;
        fs.rmSync(baseDir, { recursive: true, force: true });
      }
    });

    it('should default to ./downloads in the current folder', () => {
      const previous = process.env.DOWNLOADS_DIR;
      delete process.env.DOWNLOADS_DIR;
      try {
        assert.strictEqual(app.getDownloadsDir(), path.resolve(process.cwd(), 'downloads'));
      } finally {
        if (previous !== undefined) process.env.DOWNLOADS_DIR = previous;
      }
    });
  });

  describe('getFileName', () => {
    it('should extract filename from path with extension', () => {
      const filePath = '/path/to/file.txt';
      assert.strictEqual(getFileName(filePath), 'file.txt');
    });

    it('should extract filename from path without extension', () => {
      const filePath = '/path/to/file';
      assert.strictEqual(getFileName(filePath), 'file');
    });

    it('should handle simple filename with extension', () => {
      const filePath = 'file.txt';
      assert.strictEqual(getFileName(filePath), 'file.txt');
    });

    it('should handle simple filename without extension', () => {
      const filePath = 'file';
      assert.strictEqual(getFileName(filePath), 'file');
    });
  });

  describe('sanitizeFilename', () => {
    it('should replace forward slashes with a pipe', () => {
      // #given / #when / #then
      assert.strictEqual(sanitizeFilename('AC/DC - Thunderstruck'), 'AC|DC - Thunderstruck');
    });

    it('should replace every forward slash', () => {
      // #given / #when / #then
      assert.strictEqual(sanitizeFilename('a/b/c'), 'a|b|c');
    });

    it('should leave names without slashes unchanged', () => {
      // #given / #when / #then
      assert.strictEqual(sanitizeFilename('Re-Hash'), 'Re-Hash');
    });
  });
});
