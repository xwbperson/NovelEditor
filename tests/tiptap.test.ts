import { splitChapter } from '../src/shared/utils/splitChapter';
import { describe, expect, it } from 'vitest';
import {
  countTiptapTextMatches,
  countTiptapWords,
  countWritingCharacters,
  createTextMatchSnippets,
  extractPlainText,
  normalizeTiptapDoc,
  replaceTiptapText
} from '../src/shared/utils/tiptap';
import { chapterDisplayTitle, sanitizeChapterName, sanitizeVolumeName, volumeDisplayTitle } from '../src/shared/utils/numbering';

describe('TipTap content utilities', () => {
  it('extracts plain text from nested content', () => {
    const text = extractPlainText({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: '第一章' }]
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '青岚' },
            { type: 'text', text: '醒来。' }
          ]
        }
      ]
    });

    expect(text).toBe('第一章\n青岚醒来。');
  });

  it('counts non-whitespace writing characters', () => {
    expect(countWritingCharacters('第一章\nA B')).toBe(5);
  });

  it('normalizes invalid documents to an empty doc', () => {
    expect(normalizeTiptapDoc(null)).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }]
    });
  });

  it('counts TipTap document text without rich text marks', () => {
    expect(
      countTiptapWords({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', marks: [{ type: 'bold' }], text: '伏笔  已埋' }]
          }
        ]
      })
    ).toBe(4);
  });

  it('replaces text without removing rich text marks or node attributes', () => {
    const result = replaceTiptapText(
      {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [
              {
                type: 'text',
                marks: [{ type: 'bold' }],
                text: '旧城与旧城'
              }
            ]
          }
        ]
      },
      '旧城',
      '新城'
    );

    expect(result.replacementCount).toBe(2);
    expect(result.content).toEqual({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [
            {
              type: 'text',
              marks: [{ type: 'bold' }],
              text: '新城与新城'
            }
          ]
        }
      ]
    });
  });

  it('supports case-sensitive matching and deleting matched text', () => {
    const content = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Moon moon MOON' }] }]
    };

    expect(countTiptapTextMatches(content, 'moon')).toBe(3);
    expect(countTiptapTextMatches(content, 'moon', true)).toBe(1);
    expect(extractPlainText(replaceTiptapText(content, 'moon', '', true).content)).toBe(
      'Moon  MOON'
    );
    expect(replaceTiptapText(content, 'Moon moon MOON', '').content).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [] }]
    });
  });

  it('matches across marks, keeps the first mark, and never spans a hard break', () => {
    const marks = [{ type: 'bold' }];
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'İ.旧', marks }, { type: 'text', text: '港旧' },
      { type: 'text', text: '港之外，旧', marks }, { type: 'hardBreak' }, { type: 'text', text: '港' }
    ] }] };
    expect(countTiptapTextMatches(doc, '旧港')).toBe(2);
    const { content, replacementCount } = replaceTiptapText(doc, '旧港', '<北>');
    expect(replacementCount).toBe(2);
    expect(content.content?.[0]).toEqual({ type: 'paragraph', content: [
      { type: 'text', text: 'İ.<北>', marks }, { type: 'text', text: '<北>' },
      { type: 'text', text: '之外，旧', marks }, { type: 'hardBreak' }, { type: 'text', text: '港' }
    ] });
    expect(extractPlainText(replaceTiptapText(doc, '旧港', '').content)).toBe('İ.之外，旧\n港');
    expect(extractPlainText(replaceTiptapText(doc, '.旧', 'A').content)).toBe('İA港旧港之外，旧\n港');
  });

  it('splits rich paragraphs without duplicating text or breaking surrogate pairs', () => {
    const text = { type: 'text', marks: [{ type: 'italic' }], text: '船🌊到了' };
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [text] }] };
    const split = (offset: number) => splitChapter(doc, { block: 0, offset });
    expect(split(3).first.content).toEqual([{ type: 'paragraph', content: [{ ...text, text: '船🌊' }] }]);
    expect(split(3).second.content).toEqual([{ type: 'paragraph', content: [{ ...text, text: '到了' }] }]);
    expect(() => split(2)).toThrow('完整字符');
    expect(() => split(0)).toThrow('前后两章');
    expect(() => split(5)).toThrow('前后两章');
  });

  it('builds compact context snippets for matching text', () => {
    expect(createTextMatchSnippets('开端 风起青岚 中段 风起青岚 结尾', '风起青岚', false, 1)).toEqual([
      '开端 风起青岚 中段 风起青岚 结尾'
    ]);
  });
});

describe('numbering helpers', () => {
  it('uses Arabic numerals for volume titles', () => {
    expect(volumeDisplayTitle(1)).toBe('第1卷');
    expect(volumeDisplayTitle(12, '旧都篇')).toBe('第12卷 旧都篇');
  });

  it('generates chapter titles from an automatic number and user-provided name', () => {
    expect(chapterDisplayTitle(2, '风起青岚')).toBe('第2章 风起青岚');
    expect(chapterDisplayTitle(3)).toBe('第3章');
  });

  it('strips a manually typed chapter prefix before generating the final title', () => {
    expect(sanitizeChapterName('第2章 风起青岚')).toBe('风起青岚');
    expect(sanitizeChapterName('第一章 风起青岚')).toBe('风起青岚');
    expect(sanitizeVolumeName('第2卷 旧都篇')).toBe('旧都篇');
    expect(sanitizeVolumeName('第一卷 旧都篇')).toBe('旧都篇');
  });
});
