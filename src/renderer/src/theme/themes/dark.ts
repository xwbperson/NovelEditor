import { defineTheme } from '../palette';

export default defineTheme({
  id: 'dark',
  name: '夜墨',
  scheme: 'dark',
  colors: {
    bg: '#111827',
    surface: '#182234',
    layer: '#212e45',
    ink: '#e3ebfa',
    soft: '#b7c4da',
    muted: '#94a5c1',
    accent: '#92b4ff',
    violet: '#c8adfa',
    danger: '#ff94a9',
    success: '#7ad6b4',
    warning: '#ffc580',
    editor: '#141e2e',
    paperInk: '#dae4f3',
    contrast: '#102143',
    sky: '#243859',
    lake: '#55749f',
    ridge: '#122541',
    deep: '#091729',
    sun: '#ffe2b1'
  },
  components: {
    navigation: { background: '#151e30' },
    editor: { toolbar: '#141e2e' },
    field: { border: '#384760' }
  }
});
