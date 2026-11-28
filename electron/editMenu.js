// Menu templates, kept free of any Electron imports so they can be tested in
// plain Node. Electron windows have NO right-click menu by default, so without
// this there is nowhere to choose "Paste" with the mouse, and no Edit menu
// to carry the Ctrl+C / Ctrl+V / Ctrl+X / Ctrl+A shortcuts.

/** Right-click menu for text fields and selected text (params come from Electron's 'context-menu' event). */
function contextMenuTemplate(params) {
  const flags = params.editFlags || {};
  const hasSelection = !!(params.selectionText && params.selectionText.trim());
  if (!params.isEditable && !hasSelection) return null; // nothing useful to offer on plain page background
  return [
    { role: 'cut', enabled: !!params.isEditable && !!flags.canCut },
    { role: 'copy', enabled: hasSelection || !!flags.canCopy },
    { role: 'paste', enabled: !!params.isEditable && !!flags.canPaste },
    { type: 'separator' },
    { role: 'selectAll' },
  ];
}

/** Application menu: hidden by default (press Alt to show), but its Edit roles keep the standard shortcuts working. */
function applicationMenuTemplate() {
  return [
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
}

module.exports = { contextMenuTemplate, applicationMenuTemplate };
