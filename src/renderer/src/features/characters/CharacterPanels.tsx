import { Button, Empty, Input, Select, Tag } from 'antd';
import { DeleteOutlined, LinkOutlined, PlusOutlined, SaveOutlined, UploadOutlined, UserOutlined } from '@ant-design/icons';
import { CHARACTER_TEMPLATES, getCharacterTemplate } from '@shared/config/characterTemplates';
import type { CharacterProfile, Foreshadowing, VolumeSummary } from '@shared/types/domain';
import { LinkedChapters } from '../../components/LinkedChapters';
import { type ChapterOption, type MilestoneDraft, type RelationDraft, type AttributeDraft, statusOptions, statusLabels, roleOptions, roleLabels, attributeTypeOptions } from './profileFields';

export function CharacterStat({
  label,
  value,
  note,
  tone = 'default'
}: {
  label: string;
  value: number;
  note: string;
  tone?: 'default' | 'cyan' | 'warning' | 'purple';
}): JSX.Element {
  return (
    <div className={`character-stat tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

export function CharacterAvatar({
  character,
  size
}: {
  character: Pick<CharacterProfile, 'name' | 'avatarPath' | 'roleType'>;
  size: 'small' | 'large';
}): JSX.Element {
  return (
    <span className={`character-avatar ${size} role-${character.roleType}`}>
      {character.avatarPath ? <img src={character.avatarPath} alt="" /> : <span>{character.name.slice(0, 1) || '角'}</span>}
    </span>
  );
}

export function CharacterHero({
  draft,
  saving,
  dirty,
  onPatch,
  onUpload,
  onSave,
  onDelete
}: {
  draft: CharacterProfile;
  saving: boolean;
  dirty: boolean;
  onPatch: (patch: Partial<CharacterProfile>) => void;
  onUpload: (file?: File) => void;
  onSave: () => void;
  onDelete: () => void;
}): JSX.Element {
  return (
    <section className="character-hero">
      <label className="character-avatar-uploader">
        <CharacterAvatar character={draft} size="large" />
        <span><UploadOutlined /> 更换头像</span>
        <input type="file" accept="image/*" onChange={(event) => onUpload(event.target.files?.[0])} />
      </label>
      <div className="character-hero-copy">
        <div>
          <Input
            className="character-name-input"
            title="回车后填写角色简介"
            onPressEnter={(event) => {
              if (!event.nativeEvent.isComposing && event.keyCode !== 229)
                event.currentTarget.closest('.character-hero-copy')?.querySelector('textarea')?.focus();
            }}
            value={draft.name}
            maxLength={80}
            onChange={(event) => onPatch({ name: event.target.value })}
          />
          <Tag className={`character-role-tag role-${draft.roleType}`}>{roleLabels[draft.roleType]}</Tag>
          <Tag>{statusLabels[draft.status]}</Tag>
        </div>
        <Input.TextArea
          autoSize={{ minRows: 2, maxRows: 3 }}
          maxLength={500}
          value={draft.description}
          placeholder="一句话说明这个角色是谁、想要什么、正在面对什么"
          onChange={(event) => onPatch({ description: event.target.value })}
        />
        <Select
          mode="tags"
          maxTagCount="responsive"
          value={draft.tags}
          placeholder="添加角色标签"
          onChange={(tags) => onPatch({ tags })}
        />
      </div>
      <div className="character-hero-actions">
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={onSave}>
          保存
        </Button>
        <Button danger icon={<DeleteOutlined />} onClick={onDelete}>删除</Button>
      </div>
    </section>
  );
}

export function ProfileTab({
  draft,
  chapters,
  onPatch
}: {
  draft: CharacterProfile;
  chapters: ChapterOption[];
  onPatch: (patch: Partial<CharacterProfile>) => void;
}): JSX.Element {
  const chapterOptions = chapters.map((chapter) => ({ value: chapter.id, label: chapter.label }));
  return (
    <div className="character-tab-scroll">
      <CharacterSection title="基础信息" subtitle="所有题材共用的角色底座">
        <div className="character-form-grid">
          <CharacterField label="别名 / 称号"><Input value={draft.alias} onChange={(e) => onPatch({ alias: e.target.value })} /></CharacterField>
          <CharacterField label="角色定位"><Select value={draft.roleType} options={roleOptions} onChange={(roleType) => onPatch({ roleType })} /></CharacterField>
          <CharacterField label="当前状态"><Select value={draft.status} options={statusOptions} onChange={(status) => onPatch({ status })} /></CharacterField>
          <CharacterField label="年龄"><Input value={draft.age} onChange={(e) => onPatch({ age: e.target.value })} /></CharacterField>
          <CharacterField label="性别"><Input value={draft.gender} onChange={(e) => onPatch({ gender: e.target.value })} /></CharacterField>
          <CharacterField label="身份 / 种族"><Input value={draft.identity || draft.race} onChange={(e) => onPatch({ identity: e.target.value, race: e.target.value })} /></CharacterField>
          <CharacterField label="所属阵营"><Input value={draft.faction} onChange={(e) => onPatch({ faction: e.target.value })} /></CharacterField>
          <CharacterField label="主要活动区域"><Input value={draft.region} onChange={(e) => onPatch({ region: e.target.value })} /></CharacterField>
          <CharacterField label="当前剧情阶段"><Input value={draft.currentStage} onChange={(e) => onPatch({ currentStage: e.target.value })} /></CharacterField>
          <CharacterField label="首次登场章节"><Select allowClear showSearch optionFilterProp="label" value={draft.firstAppearanceChapterId ?? undefined} options={chapterOptions} onChange={(id) => onPatch({ firstAppearanceChapterId: id ?? null })} /></CharacterField>
          <CharacterField label="退场章节"><Select allowClear showSearch optionFilterProp="label" value={draft.exitChapterId ?? undefined} options={chapterOptions} onChange={(id) => onPatch({ exitChapterId: id ?? null })} /></CharacterField>
        </div>
      </CharacterSection>

      <CharacterSection title="人物内核" subtitle="比“性格冷静”更能指导正文">
        <div className="character-form-grid">
          <CharacterField label="人物动机"><Input.TextArea rows={3} value={draft.motivation} onChange={(e) => onPatch({ motivation: e.target.value })} /></CharacterField>
          <CharacterField label="核心执念"><Input.TextArea rows={3} value={draft.obsession} onChange={(e) => onPatch({ obsession: e.target.value })} /></CharacterField>
          <CharacterField label="优势"><Input.TextArea rows={3} value={draft.strengths} onChange={(e) => onPatch({ strengths: e.target.value })} /></CharacterField>
          <CharacterField label="弱点"><Input.TextArea rows={3} value={draft.weaknesses} onChange={(e) => onPatch({ weaknesses: e.target.value })} /></CharacterField>
          <CharacterField label="恐惧"><Input.TextArea rows={3} value={draft.fear} onChange={(e) => onPatch({ fear: e.target.value })} /></CharacterField>
          <CharacterField label="价值观 / 底线"><Input.TextArea rows={3} value={draft.values} onChange={(e) => onPatch({ values: e.target.value })} /></CharacterField>
          <CharacterField label="人物秘密"><Input.TextArea rows={3} value={draft.secret} onChange={(e) => onPatch({ secret: e.target.value })} /></CharacterField>
          <CharacterField label="成长方向"><Input.TextArea rows={3} value={draft.growthDirection} onChange={(e) => onPatch({ growthDirection: e.target.value })} /></CharacterField>
        </div>
      </CharacterSection>

      <CharacterSection title="外在表现">
        <div className="character-form-grid">
          <CharacterField label="外貌特征"><Input.TextArea rows={4} value={draft.appearance} onChange={(e) => onPatch({ appearance: e.target.value })} /></CharacterField>
          <CharacterField label="性格与行为习惯"><Input.TextArea rows={4} value={draft.personality} onChange={(e) => onPatch({ personality: e.target.value })} /></CharacterField>
        </div>
      </CharacterSection>

      <CharacterSection title="角色弧光" subtitle="初始状态、关键变化与最终落点">
        <div className="character-arc-grid">
          <CharacterField label="初始状态"><Input.TextArea rows={4} value={draft.arcInitial} onChange={(e) => onPatch({ arcInitial: e.target.value })} /></CharacterField>
          <CharacterField label="中期变化"><Input.TextArea rows={4} value={draft.arcMiddle} onChange={(e) => onPatch({ arcMiddle: e.target.value })} /></CharacterField>
          <CharacterField label="最终状态"><Input.TextArea rows={4} value={draft.arcFinal} onChange={(e) => onPatch({ arcFinal: e.target.value })} /></CharacterField>
        </div>
      </CharacterSection>
    </div>
  );
}

export function TemplateTab({
  draft,
  onPatch
}: {
  draft: CharacterProfile;
  onPatch: (patch: Partial<CharacterProfile>) => void;
}): JSX.Element {
  const template = getCharacterTemplate(draft.templateType);
  return (
    <div className="character-tab-scroll">
      <div className="character-template-picker">
        <div>
          <strong>题材扩展模板</strong>
          <span>{template.description}</span>
        </div>
        <Select
          value={draft.templateType}
          options={CHARACTER_TEMPLATES.map((item) => ({ value: item.value, label: item.label }))}
          onChange={(templateType) => onPatch({ templateType })}
        />
      </div>
      {template.sections.length === 0 ? (
        <Empty description="使用“关联资料”中的自定义字段构建专属面板" />
      ) : (
        template.sections.map((section) => (
          <CharacterSection key={section.title} title={section.title}>
            <div className="character-form-grid">
              {section.fields.map((field) => (
                <CharacterField key={field.key} label={field.label}>
                  {field.multiline ? (
                    <Input.TextArea
                      rows={4}
                      value={draft.templateData[field.key] ?? ''}
                      onChange={(event) =>
                        onPatch({
                          templateData: { ...draft.templateData, [field.key]: event.target.value }
                        })
                      }
                    />
                  ) : (
                    <Input
                      value={draft.templateData[field.key] ?? ''}
                      onChange={(event) =>
                        onPatch({
                          templateData: { ...draft.templateData, [field.key]: event.target.value }
                        })
                      }
                    />
                  )}
                </CharacterField>
              ))}
            </div>
          </CharacterSection>
        ))
      )}
    </div>
  );
}

export function GrowthTab({
  draft,
  chapters,
  chapterById,
  milestoneDraft,
  setMilestoneDraft,
  onAdd,
  onDelete,
  onOpenChapter
}: {
  draft: CharacterProfile;
  chapters: ChapterOption[];
  chapterById: Map<string, ChapterOption>;
  milestoneDraft: MilestoneDraft;
  setMilestoneDraft: (value: MilestoneDraft) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onOpenChapter: (chapterId: string) => void;
}): JSX.Element {
  return (
    <div className="character-tab-scroll">
      <CharacterSection title="剧情轨迹" subtitle="记录身份、能力、关系和心理状态的关键变化">
        <div className="character-milestone-list">
          {draft.milestones.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有剧情节点" />
          ) : (
            draft.milestones.map((milestone, index) => (
              <article key={milestone.id} className="character-milestone">
                <span>{index + 1}</span>
                <div>
                  <strong>{milestone.title}</strong>
                  {milestone.chapterId ? (
                    <button type="button" onClick={() => onOpenChapter(milestone.chapterId!)}>
                      {chapterById.get(milestone.chapterId)?.label ?? '章节已删除'}
                    </button>
                  ) : null}
                  <p>{milestone.description || '未补充节点说明'}</p>
                  {milestone.statusSnapshot ? <Tag>{milestone.statusSnapshot}</Tag> : null}
                </div>
                <Button type="text" danger icon={<DeleteOutlined />} onClick={() => onDelete(milestone.id)} />
              </article>
            ))
          )}
        </div>
      </CharacterSection>
      <CharacterSection title="添加剧情节点">
        <div className="character-form-grid">
          <CharacterField label="关联章节"><Select allowClear showSearch optionFilterProp="label" value={milestoneDraft.chapterId} options={chapters.map((chapter) => ({ value: chapter.id, label: chapter.label }))} onChange={(chapterId) => setMilestoneDraft({ ...milestoneDraft, chapterId })} /></CharacterField>
          <CharacterField label="节点标题"><Input value={milestoneDraft.title} onChange={(e) => setMilestoneDraft({ ...milestoneDraft, title: e.target.value })} /></CharacterField>
          <CharacterField label="状态快照"><Input value={milestoneDraft.statusSnapshot} placeholder="例如：开始信任同伴" onChange={(e) => setMilestoneDraft({ ...milestoneDraft, statusSnapshot: e.target.value })} /></CharacterField>
          <CharacterField label="节点说明"><Input.TextArea rows={3} value={milestoneDraft.description} onChange={(e) => setMilestoneDraft({ ...milestoneDraft, description: e.target.value })} /></CharacterField>
        </div>
        <Button icon={<PlusOutlined />} onClick={onAdd}>加入剧情轨迹</Button>
      </CharacterSection>
    </div>
  );
}

export function RelationsTab({
  draft,
  characters,
  characterById,
  relationDraft,
  setRelationDraft,
  onAdd,
  onDelete
}: {
  draft: CharacterProfile;
  characters: CharacterProfile[];
  characterById: Map<string, CharacterProfile>;
  relationDraft: RelationDraft;
  setRelationDraft: (value: RelationDraft) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
}): JSX.Element {
  return (
    <div className="character-tab-scroll">
      <CharacterSection title="关系网络" subtitle="以当前角色为中心查看主要关系">
        <div className="character-relation-map">
          <div className="character-relation-center">
            <CharacterAvatar character={draft} size="small" />
            <strong>{draft.name}</strong>
          </div>
          <div className="character-relation-nodes">
            {draft.relations.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有人物关系" />
            ) : (
              draft.relations.map((relation) => {
                const target = characterById.get(relation.targetCharacterId);
                return (
                  <article key={relation.id}>
                    <span>{relation.relationType}</span>
                    <strong>{target?.name ?? '角色已删除'}</strong>
                    <p>{relation.description || '未补充关系说明'}</p>
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => onDelete(relation.id)} />
                  </article>
                );
              })
            )}
          </div>
        </div>
      </CharacterSection>
      <CharacterSection title="反向关系" subtitle="其他角色指向当前角色的关系，仅反向查询，不重复保存">
        <div className="character-relation-nodes">
          {draft.incomingRelations.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无其他角色指向当前角色的关系" />
          ) : (
            draft.incomingRelations.map((relation) => (
              <article key={relation.id}>
                <span>{relation.relationType}</span>
                <strong>{characterById.get(relation.sourceCharacterId)?.name ?? '角色已删除'}</strong>
                <p>{relation.description || '未补充关系说明'}</p>
              </article>
            ))
          )}
        </div>
      </CharacterSection>
      <CharacterSection title="添加人物关系">
        <div className="character-form-grid">
          <CharacterField label="关联角色"><Select showSearch optionFilterProp="label" value={relationDraft.targetCharacterId} options={characters.filter((item) => item.id !== draft.id).map((item) => ({ value: item.id, label: item.name }))} onChange={(targetCharacterId) => setRelationDraft({ ...relationDraft, targetCharacterId })} /></CharacterField>
          <CharacterField label="关系名称"><Input value={relationDraft.relationType} placeholder="例如：师父、宿敌、盟友" onChange={(e) => setRelationDraft({ ...relationDraft, relationType: e.target.value })} /></CharacterField>
          <CharacterField label="关系说明"><Input.TextArea rows={3} value={relationDraft.description} onChange={(e) => setRelationDraft({ ...relationDraft, description: e.target.value })} /></CharacterField>
        </div>
        <Button icon={<LinkOutlined />} onClick={onAdd}>添加关系</Button>
      </CharacterSection>
    </div>
  );
}

export function ReferencesTab({
  draft,
  volumes,
  foreshadowings,
  attributeDraft,
  setAttributeDraft,
  onPatch,
  onAddAttribute,
  onDeleteAttribute,
  onOpenChapter,
  onOpenForeshadowing
}: {
  draft: CharacterProfile;
  volumes: VolumeSummary[];
  foreshadowings: Foreshadowing[];
  attributeDraft: AttributeDraft;
  setAttributeDraft: (value: AttributeDraft) => void;
  onPatch: (patch: Partial<CharacterProfile>) => void;
  onAddAttribute: () => void;
  onDeleteAttribute: (id: string) => void;
  onOpenChapter: (chapterId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
}): JSX.Element {
  return (
    <div className="character-tab-scroll">
      <CharacterSection title="出场章节">
        <LinkedChapters
          volumes={volumes}
          chapterIds={draft.linkedChapterIds ?? []}
          emptyText="还没有章节关联这个角色"
          onOpenChapter={onOpenChapter}
        />
      </CharacterSection>
      <CharacterSection title="关联伏笔" subtitle="角色页与伏笔管理使用同一份关联">
        <Select
          mode="multiple"
          showSearch
          allowClear
          maxTagCount="responsive"
          optionFilterProp="label"
          value={draft.linkedForeshadowingIds}
          options={foreshadowings.map((item) => ({ value: item.id, label: item.title }))}
          onChange={(linkedForeshadowingIds) => onPatch({ linkedForeshadowingIds })}
        />
        <div className="character-linked-clues">
          {draft.linkedForeshadowingIds.map((id) => {
            const clue = foreshadowings.find((item) => item.id === id);
            return clue ? (
              <button key={id} type="button" onClick={() => onOpenForeshadowing(id)}>
                <BulbLabel status={clue.status} title={clue.title} />
              </button>
            ) : null;
          })}
        </div>
      </CharacterSection>
      <CharacterSection title="自定义字段" subtitle="补充命格、污染值、职业阶位等特殊世界观信息">
        <div className="character-attribute-list">
          {draft.attributes.map((attribute) => (
            <article key={attribute.id}>
              <div><strong>{attribute.name}</strong><small>{attributeTypeOptions.find((item) => item.value === attribute.valueType)?.label}</small></div>
              <span>{attribute.value || '未填写'}</span>
              <Button type="text" danger icon={<DeleteOutlined />} onClick={() => onDeleteAttribute(attribute.id)} />
            </article>
          ))}
        </div>
        <div className="character-attribute-draft">
          <Input value={attributeDraft.name} placeholder="字段名称" onChange={(e) => setAttributeDraft({ ...attributeDraft, name: e.target.value })} />
          <Select value={attributeDraft.valueType} options={attributeTypeOptions} onChange={(valueType) => setAttributeDraft({ ...attributeDraft, valueType })} />
          <Input value={attributeDraft.value} placeholder="字段值" onChange={(e) => setAttributeDraft({ ...attributeDraft, value: e.target.value })} />
          <Button icon={<PlusOutlined />} onClick={onAddAttribute}>添加字段</Button>
        </div>
      </CharacterSection>
    </div>
  );
}

export function NotesTab({
  draft,
  onPatch
}: {
  draft: CharacterProfile;
  onPatch: (patch: Partial<CharacterProfile>) => void;
}): JSX.Element {
  return (
    <div className="character-tab-scroll">
      <CharacterSection title="正文写作提醒" subtitle="在角色写作助手中优先显示">
        <Input.TextArea rows={8} maxLength={3000} showCount value={draft.writingNote} placeholder="例如：与黑衣人对话时保持警惕，不要提前暴露血脉秘密。" onChange={(e) => onPatch({ writingNote: e.target.value })} />
      </CharacterSection>
      <CharacterSection title="作者备注">
        <Input.TextArea rows={10} maxLength={5000} showCount value={draft.authorNote} placeholder="记录灵感来源、删改想法、人物原型等作者私有信息。" onChange={(e) => onPatch({ authorNote: e.target.value })} />
      </CharacterSection>
    </div>
  );
}

export function CharacterAssistant({
  draft,
  chapterById,
  foreshadowingById,
  characterById,
  onOpenChapter,
  onOpenForeshadowing
}: {
  draft: CharacterProfile;
  chapterById: Map<string, ChapterOption>;
  foreshadowingById: Map<string, Foreshadowing>;
  characterById: Map<string, CharacterProfile>;
  onOpenChapter: (chapterId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
}): JSX.Element {
  const recentChapters = [...(draft.linkedChapterIds ?? [])]
    .sort((left, right) => (chapterById.get(right)?.order ?? -1) - (chapterById.get(left)?.order ?? -1))
    .slice(0, 4);
  const unresolvedClues = draft.linkedForeshadowingIds
    .map((id) => foreshadowingById.get(id))
    .filter((item): item is Foreshadowing => Boolean(item))
    .filter((item) => item.status !== 'recovered' && item.status !== 'abandoned');

  return (
    <>
      <header className="character-assistant-header">
        <div><strong>角色写作助手</strong><span>{draft.name}</span></div>
        <UserOutlined />
      </header>
      <div className="character-assistant-scroll">
        {!draft.motivation || !draft.weaknesses || !draft.arcFinal ? (
          <div className="character-assistant-alert">
            <strong>档案尚未完整</strong>
            <span>
              {[!draft.motivation && '人物动机', !draft.weaknesses && '人物弱点', !draft.arcFinal && '弧光终点']
                .filter(Boolean)
                .join('、')}
              仍为空。
            </span>
          </div>
        ) : null}
        <AssistantCard title="当前剧情状态" tag={draft.currentStage || statusLabels[draft.status]}>
          <p>{draft.writingNote || draft.growthDirection || '还没有为这个角色填写正文写作提醒。'}</p>
        </AssistantCard>
        <AssistantCard title="人物内核" tag={roleLabels[draft.roleType]}>
          <dl>
            <div><dt>动机</dt><dd>{draft.motivation || '未填写'}</dd></div>
            <div><dt>弱点</dt><dd>{draft.weaknesses || '未填写'}</dd></div>
            <div><dt>秘密</dt><dd>{draft.secret || '未填写'}</dd></div>
          </dl>
        </AssistantCard>
        <AssistantCard title="关联伏笔" tag={`${unresolvedClues.length} 条未解决`}>
          <div className="character-assistant-links">
            {unresolvedClues.length === 0 ? <span>暂无未解决伏笔</span> : unresolvedClues.map((clue) => (
              <button key={clue.id} type="button" onClick={() => onOpenForeshadowing(clue.id)}>
                <BulbLabel status={clue.status} title={clue.title} />
              </button>
            ))}
          </div>
        </AssistantCard>
        <AssistantCard title="近期登场" tag={`${draft.linkedChapterIds?.length ?? 0} 章`}>
          <div className="character-assistant-links">
            {recentChapters.length === 0 ? <span>暂无出场章节</span> : recentChapters.map((chapterId) => (
              <button key={chapterId} type="button" onClick={() => onOpenChapter(chapterId)}>
                {chapterById.get(chapterId)?.label ?? '章节已删除'}
              </button>
            ))}
          </div>
        </AssistantCard>
        <AssistantCard title="主要关系" tag={`${draft.relations.length} 条`}>
          <div className="character-assistant-links">
            {draft.relations.length === 0 ? <span>暂无人物关系</span> : draft.relations.slice(0, 5).map((relation) => (
              <span key={relation.id}>{relation.relationType} · {characterById.get(relation.targetCharacterId)?.name ?? '角色已删除'}</span>
            ))}
          </div>
        </AssistantCard>
      </div>
    </>
  );
}

function AssistantCard({ title, tag, children }: { title: string; tag: string; children: React.ReactNode }): JSX.Element {
  return (
    <section className="character-assistant-card">
      <header><strong>{title}</strong><Tag>{tag}</Tag></header>
      {children}
    </section>
  );
}

function BulbLabel({ status, title }: { status: Foreshadowing['status']; title: string }): JSX.Element {
  return (
    <span className={`character-clue-label status-${status}`}>
      <i />
      <span>{title}</span>
    </span>
  );
}

function CharacterSection({
  title,
  subtitle,
  children
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <section className="character-section">
      <header>
        <strong>{title}</strong>
        {subtitle ? <span>{subtitle}</span> : null}
      </header>
      <div>{children}</div>
    </section>
  );
}

function CharacterField({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <label className="character-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
