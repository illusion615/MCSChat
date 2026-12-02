/**
 * FileUploadController
 * Extracted from Application controller to handle attachment selection,
 * drag-and-drop, clipboard image paste, file size validation, preview rendering,
 * and multipart DirectLine upload progress.
 */

import { DOMUtils } from '../utils/domUtils.js';
import { Utils } from '../utils/helpers.js';

export const MAX_FILE_SIZE = 4 * 1024 * 1024; // 4 MB DirectLine server hard limit

export class FileUploadController {
    /**
     * @param {import('./application.js').Application} app
     */
    constructor(app) {
        this.app = app;
    }

    get elements() {
        return this.app.elements;
    }

    get selectedFiles() {
        return this.app.selectedFiles;
    }

    set selectedFiles(files) {
        this.app.selectedFiles = files;
    }

    /**
     * Attach file upload, drag-drop, and clipboard paste event listeners
     */
    attachListeners() {
        const el = this.elements;

        DOMUtils.addEventListener(el.attachButton, 'click', () => {
            el.fileInput?.click();
        });

        DOMUtils.addEventListener(el.fileInput, 'change', (e) => {
            this.handleFileSelection(e);
        });

        DOMUtils.addEventListener(el.removeFileButton, 'click', () => {
            this.removeAllSelectedFiles();
        });

        DOMUtils.addEventListener(el.chatWindow, 'dragover', (e) => {
            this.handleDragOver(e);
        });

        DOMUtils.addEventListener(el.chatWindow, 'dragleave', (e) => {
            this.handleDragLeave(e);
        });

        DOMUtils.addEventListener(el.chatWindow, 'drop', (e) => {
            this.handleFileDrop(e);
        });

        DOMUtils.addEventListener(el.userInput, 'paste', (e) => {
            this.handlePasteImage(e);
        });
    }

    /**
     * Map file extension to display icon
     * @param {File} file
     * @returns {string}
     */
    fileTypeIcon(file) {
        const ext = (file?.name || '').split('.').pop().toLowerCase();
        if (['pdf'].includes(ext)) return '📄';
        if (['doc', 'docx'].includes(ext)) return '📝';
        if (['xls', 'xlsx'].includes(ext)) return '📊';
        if (['ppt', 'pptx'].includes(ext)) return '📑';
        if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return '🖼️';
        if (['txt'].includes(ext)) return '📃';
        return '📎';
    }

    /**
     * Validate and append files within MAX_FILE_SIZE
     * @param {File[]} files
     * @param {string} [errorLabel]
     */
    acceptFiles(files, errorLabel = null) {
        const rejected = [];
        for (const file of files) {
            if (file.size > MAX_FILE_SIZE) {
                rejected.push(file.name);
            } else {
                this.selectedFiles.push(file);
            }
        }

        if (rejected.length) {
            this.app.showErrorMessage(
                errorLabel || `File(s) too large (max 4 MB): ${rejected.join(', ')}`
            );
        }

        if (this.selectedFiles.length > 0) {
            this.showFilePreview();
        }
    }

    handleFileSelection(event) {
        const files = Array.from(event.target?.files || []);
        if (!files.length) return;
        this.acceptFiles(files);
        event.target.value = '';
    }

    removeSelectedFileAt(index) {
        this.selectedFiles.splice(index, 1);
        if (this.selectedFiles.length === 0) {
            this.hideFilePreview();
        } else {
            this.showFilePreview();
        }
    }

    removeAllSelectedFiles() {
        this.selectedFiles = [];
        this.hideFilePreview();
        if (this.elements.fileInput) this.elements.fileInput.value = '';
    }

    showFilePreview() {
        if (!this.elements.filePreviewContainer) return;
        const container = this.elements.filePreviewContainer;
        const listEl = document.getElementById('filePreviewList');
        if (!listEl) return;

        listEl.innerHTML = '';
        this.selectedFiles.forEach((file, idx) => {
            const item = document.createElement('div');
            item.className = 'file-preview-item';
            item.innerHTML = `
                <span class="file-type-icon">${this.fileTypeIcon(file)}</span>
                <span class="file-preview-name" title="${Utils.escapeHtml(file.name)}">${Utils.escapeHtml(file.name)}</span>
                <span class="file-preview-size">${Utils.formatBytes(file.size)}</span>
            `;
            const removeBtn = document.createElement('button');
            removeBtn.className = 'file-preview-remove';
            removeBtn.title = 'Remove';
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', () => this.removeSelectedFileAt(idx));
            item.appendChild(removeBtn);
            listEl.appendChild(item);
        });

        container.style.display = 'block';
        if (this.elements.uploadProgressBar) this.elements.uploadProgressBar.style.display = 'none';
    }

    hideFilePreview() {
        if (this.elements.filePreviewContainer) {
            this.elements.filePreviewContainer.style.display = 'none';
        }
    }

    handleDragOver(event) {
        event.preventDefault();
        if (this.elements.chatWindow) this.elements.chatWindow.classList.add('drag-over');
    }

    handleDragLeave() {
        if (this.elements.chatWindow) this.elements.chatWindow.classList.remove('drag-over');
    }

    handleFileDrop(event) {
        event.preventDefault();
        if (this.elements.chatWindow) this.elements.chatWindow.classList.remove('drag-over');

        const files = Array.from(event.dataTransfer?.files || []);
        if (!files.length) return;
        this.acceptFiles(files);
    }

    handlePasteImage(event) {
        const items = Array.from(event.clipboardData?.items || []);
        const imageItems = items.filter(item => item.type.startsWith('image/'));
        if (imageItems.length === 0) return;

        event.preventDefault();

        const pastedFiles = [];
        let rejected = false;
        for (const item of imageItems) {
            const blob = item.getAsFile();
            if (!blob) continue;

            if (blob.size > MAX_FILE_SIZE) {
                rejected = true;
                continue;
            }

            const ext = blob.type.split('/')[1] || 'png';
            const fileName = `pasted-image-${Date.now()}.${ext}`;
            pastedFiles.push(new File([blob], fileName, { type: blob.type }));
        }

        if (rejected) {
            this.app.showErrorMessage('Pasted image too large (max 4 MB)');
        }

        if (pastedFiles.length > 0) {
            this.selectedFiles.push(...pastedFiles);
            this.showFilePreview();
        }
    }

    showUploadProgress(percent, statusText) {
        if (this.elements.uploadProgressBar) {
            this.elements.uploadProgressBar.style.display = 'flex';
        }
        if (this.elements.uploadProgressFill) {
            this.elements.uploadProgressFill.style.width = `${percent}%`;
        }
        if (this.elements.uploadProgressText) {
            this.elements.uploadProgressText.textContent = statusText || `${Math.round(percent)}%`;
        }
    }

    hideUploadProgress() {
        if (this.elements.uploadProgressBar) {
            this.elements.uploadProgressBar.style.display = 'none';
        }
    }

    async sendMessageWithFiles(text, files) {
        const label = files.length === 1
            ? `Uploading: ${files[0].name}`
            : `Uploading 0/${files.length}...`;
        this.showUploadProgress(0, label);
        if (this.elements.sendButton) this.elements.sendButton.disabled = true;

        try {
            await this.app.getConnectorForAgent().sendMessageWithFiles(text, files, (progress) => {
                const percent = Math.round(progress * 100);
                const currentFile = Math.min(Math.floor(progress * files.length) + 1, files.length);
                const progressLabel = files.length === 1
                    ? `Uploading: ${files[0].name} ${percent}%`
                    : `Uploading ${currentFile}/${files.length}... ${percent}%`;
                this.showUploadProgress(percent, progressLabel);
            });
            this.showUploadProgress(100, 'Sent');
            setTimeout(() => this.hideUploadProgress(), 1500);
        } catch (error) {
            console.error('File upload failed:', error);
            this.hideUploadProgress();
            this.app.showErrorMessage('Failed to upload file: ' + (error.message || 'Unknown error'));
        } finally {
            if (this.elements.sendButton) this.elements.sendButton.disabled = false;
        }
    }
}
