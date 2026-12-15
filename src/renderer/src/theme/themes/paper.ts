import { defineTheme } from '../palette';

export default defineTheme({
  id: 'paper',
  name: '暖纸',
  scheme: 'light',
  colors: {
    bg: '#f3efe5',
    surface: '#fffdf6',
    layer: '#f3eddf',
    ink: '#372e2a',
    soft: '#645548',
    muted: '#7c6c59',
    accent: '#99522f',
    violet: '#7c557c',
    danger: '#aa3846',
    success: '#507248',
    warning: '#935c15',
    editor: '#faf4e5',
    paperInk: '#40332b',
    contrast: '#ffffff',
    sky: '#f4e5c9',
    lake: '#f8eed7',
    ridge: '#9e7657',
    deep: '#594136',
    sun: '#df7044'
  },
  components: {
    navigation: { background: '#f9f3e7' },
    editor: { toolbar: '#faf4e5' },
    field: { border: '#ddd1bd' }
  }
});
