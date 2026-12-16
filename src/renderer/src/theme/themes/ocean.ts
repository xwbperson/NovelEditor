import { defineTheme } from '../palette';

export default defineTheme({
  id: 'ocean',
  name: '深海',
  scheme: 'dark',
  colors: {
    bg: '#071e2e',
    surface: '#0d293e',
    layer: '#163b53',
    ink: '#e2f5ff',
    soft: '#b4d5e5',
    muted: '#92b6cb',
    accent: '#68d4ff',
    violet: '#bfb2fc',
    danger: '#ff8b9b',
    success: '#6bdbbd',
    warning: '#ffca84',
    editor: '#0b2336',
    paperInk: '#d9edf6',
    contrast: '#052339',
    sky: '#17455e',
    lake: '#185779',
    ridge: '#56a4bd',
    deep: '#133e56',
    sun: '#f7bc7c'
  },
  components: { field: { border: '#295471' }, editor: { toolbar: '#0d293e' } }
});
