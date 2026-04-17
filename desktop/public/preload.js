const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('api', {
  appName: 'Crisis Mapping',
  appVersion: '1.0.0',
});
