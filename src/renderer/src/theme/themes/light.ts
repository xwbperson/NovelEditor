import { defineTheme } from '../palette';

export default defineTheme({
  id: 'light',
  name: '晴昼',
  scheme: 'light',
  colors: {
    bg: '#f2f5fc',
    surface: '#ffffff',
    layer: '#edf2fb',
    ink: '#1c2944',
    soft: '#52637f',
    muted: '#687895',
    accent: '#355ec7',
    violet: '#7253b5',
    danger: '#b43854',
    success: '#21795e',
    warning: '#9f5c0e',
    editor: '#fefeff',
    paperInk: '#26334a',
    contrast: '#ffffff',
    sky: '#e3edff',
    lake: '#e6effa',
    ridge: '#486eae',
    deep: '#284778',
    sun: '#ee925c'
  },
  components: {
    navigation: { background: '#f8faff' },
    editor: { toolbar: '#fefeff' },
    field: { border: '#d8e0ee' }
  }
});
