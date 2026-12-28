const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const isDev = process.env.NODE_ENV === 'development';

// ─── نسخ ملف إلى حافظة ويندوز بنظام FileDropList (CF_HDROP) ───
function copyFileToWindowsClipboard(filePath) {
  const fs = require('fs');
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    const psScript = `Set-Clipboard -LiteralPath '${filePath.replace(/'/g, "''")}'`;
    const b64 = Buffer.from(psScript, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', b64], { windowsHide: true });
    child.on('error', (err) => console.warn('[ELECTRON] Failed to copy file to clipboard:', err?.message));
  } catch (err) {
    console.warn('[ELECTRON] Error executing Set-Clipboard:', err?.message);
  }
}

// إعدادات النافذة الرئيسية
let mainWindow;

// إنشاء النافذة الرئيسية
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: true
    },
    icon: path.join(__dirname, '../public/favicon.ico'),
    title: 'نظام إدارة المبيعات - إبراهيم العراقي',
    titleBarStyle: 'default',
    show: false, // إخفاء النافذة حتى تحميل المحتوى
    frame: true,
    resizable: true,
    maximizable: true,
    minimizable: true,
    closable: true
  });

  // تحميل التطبيق
  if (isDev) {
    // في وضع التطوير
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    // في وضع الإنتاج
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // إظهار النافذة عند تحميل المحتوى
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    
    // التركيز على النافذة
    if (isDev) {
      mainWindow.focus();
    }
  });

  // إعداد قائمة التطبيق
  createMenu();

  // معالجة إغلاق النافذة
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // منع التنقل إلى روابط خارجية
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url).catch((err) => {
      console.warn('[ELECTRON] Failed to open external URL:', url, err);
    });
    return { action: 'deny' };
  });

  // معالجة الأخطاء
  mainWindow.webContents.on('crashed', () => {
    dialog.showErrorBox('خطأ في التطبيق', 'حدث خطأ غير متوقع. سيتم إعادة تشغيل التطبيق.');
    app.relaunch();
    app.exit(0);
  });
}

// إنشاء قائمة التطبيق
function createMenu() {
  const template = [
    {
      label: 'ملف',
      submenu: [
        {
          label: 'جديد',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            // إضافة وظيفة جديدة
            mainWindow.webContents.send('menu-new');
          }
        },
        {
          label: 'فتح',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const result = await dialog.showOpenDialog(mainWindow, {
              properties: ['openFile'],
              filters: [
                { name: 'ملفات البيانات', extensions: ['json', 'csv'] }
              ]
            });
            
            if (!result.canceled) {
              mainWindow.webContents.send('menu-open', result.filePaths[0]);
            }
          }
        },
        {
          label: 'حفظ',
          accelerator: 'CmdOrCtrl+S',
          click: () => {
            mainWindow.webContents.send('menu-save');
          }
        },
        { type: 'separator' },
        {
          label: 'إعدادات',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            mainWindow.webContents.send('menu-settings');
          }
        },
        { type: 'separator' },
        {
          label: 'خروج',
          accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Ctrl+Q',
          click: () => {
            app.quit();
          }
        }
      ]
    },
    {
      label: 'تحرير',
      submenu: [
        { role: 'undo', label: 'تراجع' },
        { role: 'redo', label: 'إعادة' },
        { type: 'separator' },
        { role: 'cut', label: 'قص' },
        { role: 'copy', label: 'نسخ' },
        { role: 'paste', label: 'لصق' },
        { role: 'selectall', label: 'تحديد الكل' }
      ]
    },
    {
      label: 'عرض',
      submenu: [
        { role: 'reload', label: 'إعادة تحميل' },
        { role: 'forceReload', label: 'إعادة تحميل قسري' },
        { role: 'toggleDevTools', label: 'أدوات المطور' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'إعادة تعيين التكبير' },
        { role: 'zoomIn', label: 'تكبير' },
        { role: 'zoomOut', label: 'تصغير' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'ملء الشاشة' }
      ]
    },
    {
      label: 'نافذة',
      submenu: [
        { role: 'minimize', label: 'تصغير' },
        { role: 'close', label: 'إغلاق' }
      ]
    },
    {
      label: 'مساعدة',
      submenu: [
        {
          label: 'حول التطبيق',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'حول التطبيق',
              message: 'نظام إدارة المبيعات',
              detail: 'إصدار 2.0.0\nتم تطويره بواسطة إبراهيم العراقي\n\nنظام متكامل لإدارة نقاط البيع والمخزون'
            });
          }
        },
        {
          label: 'دليل المستخدم',
          click: () => {
            shell.openExternal('https://github.com/your-repo/pos-system/wiki');
          }
        }
      ]
    }
  ];

  // إضافة قائمة خاصة بـ macOS
  if (process.platform === 'darwin') {
    template.unshift({
      label: app.getName(),
      submenu: [
        { role: 'about', label: 'حول التطبيق' },
        { type: 'separator' },
        { role: 'services', label: 'الخدمات' },
        { type: 'separator' },
        { role: 'hide', label: 'إخفاء' },
        { role: 'hideothers', label: 'إخفاء الآخرين' },
        { role: 'unhide', label: 'إظهار الكل' },
        { type: 'separator' },
        { role: 'quit', label: 'خروج' }
      ]
    });
  }

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// معالجة أحداث التطبيق
app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// معالجة الأحداث من عملية العرض
ipcMain.handle('app-version', () => {
  return app.getVersion();
});

ipcMain.handle('app-path', () => {
  return app.getAppPath();
});

ipcMain.handle('show-save-dialog', async (event, options) => {
  const result = await dialog.showSaveDialog(mainWindow, options);
  return result;
});

ipcMain.handle('show-open-dialog', async (event, options) => {
  const result = await dialog.showOpenDialog(mainWindow, options);
  return result;
});

ipcMain.handle('show-message-box', async (event, options) => {
  const result = await dialog.showMessageBox(mainWindow, options);
  return result;
});

// معالجة طلبات الطباعة
ipcMain.handle('print-invoice', async (event, data) => {
  try {
    // إرسال بيانات الفاتورة للطباعة
    mainWindow.webContents.send('print-invoice-data', data);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// معالجة النسخ الاحتياطي
ipcMain.handle('backup-data', async (event, data) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'حفظ نسخة احتياطية',
      defaultPath: `backup-${new Date().toISOString().split('T')[0]}.json`,
      filters: [
        { name: 'ملفات JSON', extensions: ['json'] }
      ]
    });

    if (!result.canceled) {
      const fs = require('fs').promises;
      await fs.writeFile(result.filePath, JSON.stringify(data, null, 2));
      return { success: true, path: result.filePath };
    }
    
    return { success: false, message: 'تم إلغاء العملية' };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// معالجة استعادة النسخة الاحتياطية
ipcMain.handle('restore-data', async (event) => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'استعادة نسخة احتياطية',
      filters: [
        { name: 'ملفات JSON', extensions: ['json'] }
      ],
      properties: ['openFile']
    });

    if (!result.canceled) {
      const fs = require('fs').promises;
      const data = await fs.readFile(result.filePaths[0], 'utf8');
      return { success: true, data: JSON.parse(data) };
    }
    
    return { success: false, message: 'تم إلغاء العملية' };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// حفظ نسخة احتياطية أسبوعية تلقائياً على قرص الجهاز في مجلد Documents
ipcMain.handle('save-weekly-backup-file', async (event, data) => {
  try {
    const fs = require('fs');
    const documentsDir = app.getPath('documents');
    const backupDir = path.join(documentsDir, 'SIS_AL_AMEEN_Backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = `نسخة_احتياطية_أسبوعية_${dateStr}.json`;
    const filePath = path.join(backupDir, fileName);

    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    console.log(`[ELECTRON] تم حفظ النسخة الاحتياطية الأسبوعية: ${filePath}`);

    // تنظيف النسخ القديمة جداً والاحتفاظ بآخر 8 نسخ أسبوعية
    try {
      const files = fs.readdirSync(backupDir)
        .filter(f => f.startsWith('نسخة_احتياطية_أسبوعية_') && f.endsWith('.json'))
        .map(f => ({ name: f, path: path.join(backupDir, f), time: fs.statSync(path.join(backupDir, f)).mtime.getTime() }))
        .sort((a, b) => b.time - a.time);

      if (files.length > 8) {
        files.slice(8).forEach(oldFile => {
          try { fs.unlinkSync(oldFile.path); } catch (_) {}
        });
      }
    } catch (_) {}

    return { success: true, filePath, fileName };
  } catch (err) {
    console.error('[ELECTRON] فشل حفظ النسخة الاحتياطية الأسبوعية:', err);
    return { success: false, error: err.message };
  }
});

// توليد ملف PDF للفاتورة وحفظه في مجلد التنزيلات وإظهاره في مستكشف ويندوز ونسخه للحافظة
ipcMain.handle('generate-invoice-pdf', async (event, { html, invoiceId, customerName }) => {
  let pdfWin = null;
  try {
    pdfWin = new BrowserWindow({
      show: false,
      width: 800,
      height: 1200,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise(resolve => setTimeout(resolve, 600));

    const pdfBuffer = await pdfWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: {
        top: 0.15,
        bottom: 0.15,
        left: 0.2,
        right: 0.2
      }
    });

    pdfWin.destroy();
    pdfWin = null;

    const fs = require('fs');
    const downloadsPath = app.getPath('downloads');
    const cleanCustomer = (customerName || '').replace(/[^\w\u0600-\u06FF\s-]/g, '').trim();
    const safeCustomer = cleanCustomer ? `_${cleanCustomer.replace(/\s+/g, '_')}` : '';
    const fileName = `فاتورة_${invoiceId}${safeCustomer}.pdf`;
    const filePath = path.join(downloadsPath, fileName);

    fs.writeFileSync(filePath, pdfBuffer);

    // نسخ ملف الـ PDF كملف في حافظة ويندوز ليتم لصقه بـ (Ctrl + V) في واتساب فوراً
    copyFileToWindowsClipboard(filePath);

    try {
      shell.showItemInFolder(filePath);
    } catch (_) {}

    return {
      success: true,
      filePath,
      fileName
    };
  } catch (error) {
    if (pdfWin) {
      try { pdfWin.destroy(); } catch (_) {}
    }
    console.error('[ELECTRON] Failed to generate PDF:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// فتح تطبيق واتساب لاختيار المحادثة أو إرسال الفاتورة للعميل
ipcMain.handle('open-whatsapp', async (event, { phone, text, filePath } = {}) => {
  if (filePath) {
    copyFileToWindowsClipboard(filePath);
  }

  const cleanPhone = phone ? String(phone).replace(/[^\d+]/g, '') : '';
  const encodedText = text ? encodeURIComponent(text) : '';

  const params = [];
  if (cleanPhone) params.push(`phone=${cleanPhone}`);
  if (encodedText) params.push(`text=${encodedText}`);
  const queryString = params.length > 0 ? `?${params.join('&')}` : '';

  const desktopUrl = params.length > 0 ? `whatsapp://send${queryString}` : `whatsapp://`;
  const webUrl = params.length > 0 ? `https://web.whatsapp.com/send${queryString}` : `https://web.whatsapp.com/`;

  try {
    await shell.openExternal(desktopUrl);
    return { success: true, method: 'desktop' };
  } catch (desktopErr) {
    console.warn('[ELECTRON] Desktop WhatsApp unavailable, trying WhatsApp Web:', desktopErr?.message);
    try {
      await shell.openExternal(webUrl);
      return { 
        success: true, 
        method: 'web', 
        fallbackMessage: 'تطبيق واتساب لسطح المكتب غير مثبت، تم فتح واتساب ويب في المتصفح.' 
      };
    } catch (webErr) {
      console.error('[ELECTRON] Failed to open WhatsApp Web:', webErr?.message);
      return { 
        success: false, 
        error: 'تعذر فتح تطبيق واتساب على هذا الجهاز.' 
      };
    }
  }
});

// منع إنشاء نوافذ جديدة
app.on('web-contents-created', (event, contents) => {
  contents.on('new-window', (event, navigationUrl) => {
    event.preventDefault();
    shell.openExternal(navigationUrl).catch((err) => {
      console.warn('[ELECTRON] Failed to open external URL:', navigationUrl, err);
    });
  });
});

// معالجة الأخطاء غير المعالجة
process.on('uncaughtException', (error) => {
  console.error('خطأ غير معالج:', error);
  dialog.showErrorBox('خطأ في التطبيق', error.message);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('رفض غير معالج:', reason);
  dialog.showErrorBox('خطأ في التطبيق', reason.toString());
});