import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { App, Button, Empty, Input, Select, Space, Switch, Tag, Typography } from 'antd';
import { DeleteOutlined, DownloadOutlined, ImportOutlined, PlusOutlined, SearchOutlined, StarFilled, StarOutlined, TagsOutlined, UploadOutlined } from '@ant-design/icons';
import type { CultivationCustomField, CultivationLibraryMeta, CultivationMethodDetail, CultivationMethodSummary, CultivationRank, CultivationRelation, CultivationStage, CultivationSystem, CultivationUser } from '@shared/types/domain';
import { ThemeToggle } from '../theme/ThemeProvider';
import { createId, hasAnyText, displayText } from '../features/cultivation/fields';
import { SystemManagerModal } from '../features/cultivation/SystemManagerModal';

type SectionProps = {
  title: string;
  children: ReactNode;
};

type FieldProps = {
  label: string;
  required?: boolean;
  children: ReactNode;
};

const methodTypes = ['内功', '外功', '心法', '剑法', '秘术', '神通', '武学'];
const methodStatuses = ['草稿', '完整', '残篇', '已弃用'];

function Section({ title, children }: SectionProps): JSX.Element {
  return (
    <section className="cultivation-section">
      <div className="cultivation-section-title">{title}</div>
      {children}
    </section>
  );
}

function Field({ label, required, children }: FieldProps): JSX.Element {
  return (
    <div className="cultivation-field">
      <label>
        {label}
        {required ? <span className="cultivation-required">*</span> : null}
      </label>
      <div>{children}</div>
    </div>
  );
}

function methodTitle(method?: Pick<CultivationMethodDetail | CultivationMethodSummary, 'name'>): string {
  return method?.name?.trim() || '未命名功法';
}

export function CultivationLibraryPage(): JSX.Element {
  const { message, modal } = App.useApp();
  const [meta, setMeta] = useState<CultivationLibraryMeta>();
  const [methods, setMethods] = useState<CultivationMethodSummary[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<CultivationMethodDetail>();
  const [systems, setSystems] = useState<CultivationSystem[]>([]);
  const [systemModalOpen, setSystemModalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>();
  const [systemFilter, setSystemFilter] = useState<string>();
  const [tagFilter, setTagFilter] = useState<string>();
  const [savingText, setSavingText] = useState('');
  const [backingUp, setBackingUp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [activeStageId, setActiveStageId] = useState<string>();
  const [conditionDraft, setConditionDraft] = useState<string>();
  const [rankDraft, setRankDraft] = useState<CultivationRank>();
  const [userDraft, setUserDraft] = useState<CultivationUser>();
  const [customFieldDraft, setCustomFieldDraft] = useState<CultivationCustomField>();
  const [relationDraft, setRelationDraft] = useState<CultivationRelation>();
  const [stageDraft, setStageDraft] = useState<CultivationStage>();
  const saveTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const latestMethodRef = useRef<CultivationMethodDetail>();
  const savePromiseRef = useRef<Promise<boolean>>();
  const systemSavePromiseRef = useRef<Promise<boolean>>();
  const pendingSaveRef = useRef(false);

  const resetDrafts = (): void => {
    setConditionDraft(undefined);
    setRankDraft(undefined);
    setUserDraft(undefined);
    setCustomFieldDraft(undefined);
    setRelationDraft(undefined);
    setStageDraft(undefined);
  };

  const loadMethods = async (): Promise<void> => {
    const result = await window.novelWorkshop.cultivation.list({
      query,
      type: typeFilter,
      systemOrGrade: systemFilter,
      tag: tagFilter
    });
    if (result.ok) {
      setMethods(result.data);
    } else {
      message.error(result.error.message);
    }
  };

  const loadSystems = async (): Promise<void> => {
    const result = await window.novelWorkshop.cultivation.listSystems();
    if (result.ok) {
      setSystems(result.data);
    } else {
      message.error(result.error.message);
    }
  };

  useEffect(() => {
    let active = true;
    void window.novelWorkshop.cultivation.meta().then((result) => {
      if (active && result.ok) {
        setMeta(result.data);
      }
    });
    void loadSystems();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadMethods(), 250);
    return () => clearTimeout(timer);
  }, [query, typeFilter, systemFilter, tagFilter]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    resetDrafts();
  }, [selectedMethod?.id]);

  const allTags = useMemo(
    () => Array.from(new Set(methods.flatMap((method) => method.tags))).sort((a, b) => a.localeCompare(b)),
    [methods]
  );

  const systemOptions = useMemo(() => {
    const values = new Set<string>();
    for (const system of systems) {
      if (system.name) {
        values.add(system.name);
      }
      for (const level of system.levels) {
        if (level.name) {
          values.add(level.name);
        }
      }
    }
    for (const method of methods) {
      if (method.system) values.add(method.system);
      if (method.grade) values.add(method.grade);
    }
    return Array.from(values).map((value) => ({ value, label: value }));
  }, [methods, systems]);

  const gradeOptions = useMemo(
    () =>
      systems.flatMap((system) =>
        system.levels.map((level) => ({
          value: level.name,
          label: system.name ? `${system.name} / ${level.name}` : level.name
        }))
      ),
    [systems]
  );

  const saveMethod = async (method: CultivationMethodDetail): Promise<boolean> => {
    latestMethodRef.current = method;
    setSavingText('保存中');
    const previousSave = savePromiseRef.current ?? Promise.resolve(true);
    const saveOperation = previousSave.catch(() => false).then(async (): Promise<boolean> => {
      const result = await window.novelWorkshop.cultivation.update({ method });
      if (!result.ok) {
        if (latestMethodRef.current === method) {
          setSavingText('保存失败');
        }
        message.error(result.error.message);
        return false;
      }

      const saved = result.data;
      if (latestMethodRef.current === method) {
        pendingSaveRef.current = false;
        setSavingText('已自动保存');
      }
      setMethods((items) => {
        const summary: CultivationMethodSummary = {
          id: saved.id,
          name: saved.name,
          description: saved.description,
          type: saved.type,
          status: saved.status,
          system: saved.system,
          grade: saved.grade,
          tags: saved.tags,
          coverImage: saved.coverImage,
          favorite: saved.favorite,
          updatedAt: saved.updatedAt
        };
        const existing = items.filter((item) => item.id !== saved.id);
        return [summary, ...existing].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
      });
      return true;
    });

    savePromiseRef.current = saveOperation;
    try {
      return await saveOperation;
    } finally {
      if (savePromiseRef.current === saveOperation) {
        savePromiseRef.current = undefined;
      }
    }
  };

  const queueSave = (method: CultivationMethodDetail): void => {
    setSelectedMethod(method);
    latestMethodRef.current = method;
    pendingSaveRef.current = true;
    setSavingText('未保存修改');

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = undefined;
      const nextMethod = latestMethodRef.current;
      if (nextMethod) {
        void saveMethod(nextMethod);
      }
    }, 700);
  };

  const patchMethod = (patch: Partial<CultivationMethodDetail>): void => {
    if (!selectedMethod) {
      return;
    }
    queueSave({ ...selectedMethod, ...patch });
  };

  const createMethod = async (): Promise<void> => {
    const result = await window.novelWorkshop.cultivation.create();
    if (result.ok) {
      setSelectedMethod(result.data);
      latestMethodRef.current = result.data;
      pendingSaveRef.current = false;
      setActiveStageId(undefined);
      resetDrafts();
      setSavingText('');
      await loadMethods();
    } else {
      message.error(result.error.message);
    }
  };

  const openMethod = async (methodId: string): Promise<void> => {
    const result = await window.novelWorkshop.cultivation.get(methodId);
    if (result.ok) {
      setSelectedMethod(result.data);
      latestMethodRef.current = result.data;
      pendingSaveRef.current = false;
      setActiveStageId(result.data.stages[0]?.id);
      resetDrafts();
      setSavingText('');
    } else {
      message.error(result.error.message);
    }
  };

  const closeDetail = (): void => {
    setSelectedMethod(undefined);
    latestMethodRef.current = undefined;
    pendingSaveRef.current = false;
    setActiveStageId(undefined);
    resetDrafts();
    setSavingText('');
  };

  const deleteMethod = (): void => {
    if (!selectedMethod) {
      return;
    }

    const method = selectedMethod;
    modal.confirm({
      title: '删除功法',
      content: `确定删除“${methodTitle(method)}”吗？此操作不可撤销。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = undefined;
        }

        latestMethodRef.current = undefined;
        pendingSaveRef.current = false;
        const result = await window.novelWorkshop.cultivation.delete(method.id);
        if (!result.ok) {
          latestMethodRef.current = method;
          pendingSaveRef.current = true;
          message.error(result.error.message);
          throw new Error(result.error.message);
        }

        setMethods((items) => items.filter((item) => item.id !== method.id));
        if (selectedMethod?.id === method.id) {
          closeDetail();
        }
        message.success('功法已删除');
        await loadMethods();
      }
    });
  };

  const uploadCover = (file?: File): void => {
    if (!file || !selectedMethod) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchMethod({ coverImage: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const flushPendingWrites = async (): Promise<boolean> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = undefined;
    }

    if (savePromiseRef.current && !(await savePromiseRef.current)) {
      return false;
    }

    if (pendingSaveRef.current && latestMethodRef.current) {
      if (!(await saveMethod(latestMethodRef.current))) {
        return false;
      }
    }

    if (systemSavePromiseRef.current && !(await systemSavePromiseRef.current)) {
      return false;
    }

    return true;
  };

  const backupLibrary = async (): Promise<void> => {
    if (backingUp || importing) return;

    setBackingUp(true);
    setSystemModalOpen(false);
    try {
      if (!(await flushPendingWrites())) {
        message.error('当前修改保存失败，已取消备份');
        return;
      }
      const result = await window.novelWorkshop.cultivation.backup();
      if (result.ok) {
        message.success(`功法大全已备份到 ${result.data.filePath}`);
      } else {
        message.error(result.error.message);
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '功法大全备份失败');
    } finally {
      setBackingUp(false);
    }
  };

  const importLibrary = async (): Promise<void> => {
    if (importing || backingUp) return;

    setImporting(true);
    setSystemModalOpen(false);
    try {
      if (!(await flushPendingWrites())) {
        message.error('当前修改保存失败，已取消导入');
        return;
      }

      const result = await window.novelWorkshop.cultivation.import();
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      if (!result.data.imported) {
        return;
      }

      closeDetail();
      await Promise.all([loadMethods(), loadSystems()]);
      const metaResult = await window.novelWorkshop.cultivation.meta();
      if (metaResult.ok) {
        setMeta(metaResult.data);
      }

      message.success(
        `导入完成：新增功法 ${result.data.methodsAdded}，覆盖 ${result.data.methodsOverwritten}；` +
          `新增体系 ${result.data.systemsAdded}，覆盖 ${result.data.systemsOverwritten}` +
          (result.data.methodsSkipped + result.data.systemsSkipped > 0
            ? `；跳过未命名内容 ${result.data.methodsSkipped + result.data.systemsSkipped}`
            : '') +
          (result.data.safetyBackupPath ? '；导入前安全备份已保留' : '')
      );
    } catch (error) {
      message.error(error instanceof Error ? error.message : '功法大全导入失败');
    } finally {
      setImporting(false);
    }
  };

  const confirmImportLibrary = (): void => {
    modal.confirm({
      title: '导入功法大全备份',
      content: '同名功法和体系会被备份内容覆盖，本地其他内容会保留。导入前会自动创建安全备份。',
      okText: '选择备份并导入',
      cancelText: '取消',
      onOk: importLibrary
    });
  };

  const addTag = (): void => {
    if (!selectedMethod) return;
    let nextTag = '';
    modal.confirm({
      title: '新建标签',
      content: <Input autoFocus maxLength={40} onChange={(event) => (nextTag = event.target.value)} />,
      okText: '添加',
      cancelText: '取消',
      onOk: () => {
        const tag = nextTag.trim();
        if (tag && !selectedMethod.tags.includes(tag)) {
          patchMethod({ tags: [...selectedMethod.tags, tag] });
        }
      }
    });
  };

  const updateArray = <T,>(key: keyof CultivationMethodDetail, items: T[]): void => {
    patchMethod({ [key]: items } as Partial<CultivationMethodDetail>);
  };

  const startRankDraft = (): void => {
    setRankDraft({ id: createId(), rankName: '', region: '', rank: '', remark: '' });
  };

  const updateRankDraft = (patch: Partial<CultivationRank>): void => {
    if (!rankDraft) return;
    setRankDraft({ ...rankDraft, ...patch });
  };

  const saveRankDraft = (): void => {
    if (!selectedMethod || !rankDraft) return;
    const rank: CultivationRank = {
      id: rankDraft.id,
      rankName: rankDraft.rankName.trim(),
      region: rankDraft.region.trim(),
      rank: rankDraft.rank.trim(),
      remark: rankDraft.remark.trim()
    };

    if (!hasAnyText([rank.rankName, rank.region, rank.rank, rank.remark])) {
      message.warning('请先填写排名信息');
      return;
    }

    updateArray<CultivationRank>('ranks', [...selectedMethod.ranks, rank]);
    setRankDraft(undefined);
  };

  const startUserDraft = (): void => {
    setUserDraft({ id: createId(), name: '', stage: '' });
  };

  const updateUserDraft = (patch: Partial<CultivationUser>): void => {
    if (!userDraft) return;
    setUserDraft({ ...userDraft, ...patch });
  };

  const saveUserDraft = (): void => {
    if (!selectedMethod || !userDraft) return;
    const user: CultivationUser = {
      id: userDraft.id,
      name: userDraft.name.trim(),
      stage: userDraft.stage.trim()
    };

    if (!hasAnyText([user.name, user.stage])) {
      message.warning('请先填写使用者信息');
      return;
    }

    updateArray<CultivationUser>('users', [...selectedMethod.users, user]);
    setUserDraft(undefined);
  };

  const startRelationDraft = (): void => {
    setRelationDraft({ id: createId(), left: '', relation: '', right: '' });
  };

  const updateRelationDraft = (patch: Partial<CultivationRelation>): void => {
    if (!relationDraft) return;
    setRelationDraft({ ...relationDraft, ...patch });
  };

  const saveRelationDraft = (): void => {
    if (!selectedMethod || !relationDraft) return;

    const relation: CultivationRelation = {
      id: relationDraft.id,
      left: relationDraft.left.trim(),
      relation: relationDraft.relation.trim(),
      right: relationDraft.right.trim()
    };

    if (!relation.left && !relation.relation && !relation.right) {
      setRelationDraft(undefined);
      return;
    }

    if (!relation.left || !relation.relation || !relation.right) {
      message.warning('请完整填写 A、关系、B 三项');
      return;
    }

    updateArray<CultivationRelation>('relations', [...selectedMethod.relations, relation]);
    setRelationDraft(undefined);
  };

  const startCustomFieldDraft = (): void => {
    setCustomFieldDraft({ id: createId(), fieldName: '', fieldValue: '' });
  };

  const updateCustomFieldDraft = (patch: Partial<CultivationCustomField>): void => {
    if (!customFieldDraft) return;
    setCustomFieldDraft({ ...customFieldDraft, ...patch });
  };

  const saveCustomFieldDraft = (): void => {
    if (!selectedMethod || !customFieldDraft) return;
    const field: CultivationCustomField = {
      id: customFieldDraft.id,
      fieldName: customFieldDraft.fieldName.trim(),
      fieldValue: customFieldDraft.fieldValue.trim()
    };

    if (!field.fieldName) {
      message.warning('请填写字段名');
      return;
    }

    updateArray<CultivationCustomField>('customFields', [...selectedMethod.customFields, field]);
    setCustomFieldDraft(undefined);
  };

  const startConditionDraft = (): void => {
    setConditionDraft('');
  };

  const saveConditionDraft = (): void => {
    if (!selectedMethod || conditionDraft === undefined) return;
    const condition = conditionDraft.trim();

    if (!condition) {
      message.warning('请填写修炼条件');
      return;
    }

    patchMethod({ conditions: [...selectedMethod.conditions, condition] });
    setConditionDraft(undefined);
  };

  const startStageDraft = (): void => {
    if (!selectedMethod) return;
    setStageDraft({
      id: createId(),
      name: '',
      realm: '',
      requirement: '',
      effect: '',
      bottleneck: '',
      breakthrough: '',
      remark: '',
      sortOrder: selectedMethod.stages.length
    });
  };

  const updateStageDraft = (patch: Partial<CultivationStage>): void => {
    if (!stageDraft) return;
    setStageDraft({ ...stageDraft, ...patch });
  };

  const saveStageDraft = (): void => {
    if (!selectedMethod || !stageDraft) return;
    const stage: CultivationStage = {
      id: stageDraft.id,
      name: stageDraft.name.trim(),
      realm: stageDraft.realm.trim(),
      requirement: stageDraft.requirement.trim(),
      effect: stageDraft.effect.trim(),
      bottleneck: stageDraft.bottleneck.trim(),
      breakthrough: stageDraft.breakthrough.trim(),
      remark: stageDraft.remark.trim(),
      sortOrder: selectedMethod.stages.length
    };

    if (!stage.name) {
      message.warning('请填写阶段名称');
      return;
    }

    patchMethod({ stages: [...selectedMethod.stages, stage] });
    setActiveStageId(stage.id);
    setStageDraft(undefined);
  };

  const deleteStage = (stageId: string): void => {
    if (!selectedMethod) return;
    const nextStages = selectedMethod.stages
      .filter((stage) => stage.id !== stageId)
      .map((stage, index) => ({ ...stage, sortOrder: index }));
    updateArray('stages', nextStages);
    setActiveStageId(nextStages[0]?.id);
  };

  const saveSystems = async (nextSystems: CultivationSystem[]): Promise<boolean> => {
    setSystems(nextSystems);
    const previousSave = systemSavePromiseRef.current ?? Promise.resolve(true);
    const saveOperation = previousSave.catch(() => false).then(async (): Promise<boolean> => {
      const result = await window.novelWorkshop.cultivation.saveSystems({ systems: nextSystems });
      if (!result.ok) {
        message.error(result.error.message);
        return false;
      }
      if (systemSavePromiseRef.current === saveOperation) {
        setSystems(result.data);
      }
      return true;
    });
    systemSavePromiseRef.current = saveOperation;
    try {
      return await saveOperation;
    } finally {
      if (systemSavePromiseRef.current === saveOperation) {
        systemSavePromiseRef.current = undefined;
      }
    }
  };

  const sortedStages = selectedMethod?.stages.slice().sort((left, right) => left.sortOrder - right.sortOrder) ?? [];
  const activeStage = sortedStages.find((stage) => stage.id === activeStageId) ?? sortedStages[0];

  return (
    <section className={`cultivation-page${backingUp || importing ? ' is-data-busy' : ''}`}>
      <header className="cultivation-topbar">
        <div>
          <Typography.Title level={2}>功法大全</Typography.Title>
          <Typography.Text type="secondary">跨书共享的功法、秘术、神通与修炼阶段资料库</Typography.Text>
        </div>
        <div className="cultivation-topbar-actions">
          {meta ? <Typography.Text className="tool-db-path" type="secondary">本地资料库 · 自动保存</Typography.Text> : null}
          <Button
            icon={<DownloadOutlined />}
            loading={backingUp}
            disabled={importing}
            onClick={() => void backupLibrary()}
          >
            备份
          </Button>
          <Button
            icon={<ImportOutlined />}
            loading={importing}
            disabled={backingUp}
            onClick={confirmImportLibrary}
          >
            导入
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <main className={selectedMethod ? 'cultivation-main' : 'cultivation-main list-only'}>
        <aside className="cultivation-list-panel">
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索功法名称 / 简介 / 标签 / 使用者"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div className="cultivation-filters">
            <Select
              allowClear
              placeholder="功法类型"
              value={typeFilter}
              options={methodTypes.map((value) => ({ value, label: value }))}
              onChange={setTypeFilter}
            />
            <Select
              allowClear
              showSearch
              placeholder="体系 / 品阶"
              value={systemFilter}
              options={systemOptions}
              onChange={setSystemFilter}
            />
            <Select
              allowClear
              showSearch
              placeholder="属性"
              value={tagFilter}
              options={allTags.map((value) => ({ value, label: value }))}
              onChange={setTagFilter}
            />
            <Button
              danger
              onClick={() => {
                setQuery('');
                setTypeFilter(undefined);
                setSystemFilter(undefined);
                setTagFilter(undefined);
              }}
            >
              重置
            </Button>
          </div>

          <div className="cultivation-actions">
            <Button type="primary" icon={<PlusOutlined />} block onClick={() => void createMethod()}>
              新建功法
            </Button>
            <Button type="primary" icon={<TagsOutlined />} block onClick={() => setSystemModalOpen(true)}>
              查看体系
            </Button>
          </div>

          <div className="cultivation-method-list">
            {methods.length === 0 ? (
              <Empty description="暂无功法" />
            ) : (
              methods.map((method) => (
                <button
                  key={method.id}
                  className={method.id === selectedMethod?.id ? 'cultivation-method-card selected' : 'cultivation-method-card'}
                  type="button"
                  onClick={() => void openMethod(method.id)}
                >
                  <span className="cultivation-method-thumb">
                    {method.coverImage ? <img src={method.coverImage} alt="" /> : null}
                  </span>
                  <span className="cultivation-method-body">
                    <span className="cultivation-method-name">{methodTitle(method)}</span>
                    <span className="cultivation-method-desc">{method.description || '暂无简介'}</span>
                    <span className="cultivation-chip-row">
                      {method.tags.slice(0, 3).map((tag) => (
                        <span className="cultivation-chip" key={tag}>{tag}</span>
                      ))}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="cultivation-list-footer">共 {methods.length} 条功法</div>
        </aside>

        {selectedMethod ? (
          <section className="cultivation-detail-panel">
            <div className="cultivation-detail-card">
              <div className="cultivation-detail-header">
                <label className="cultivation-cover-uploader">
                  {selectedMethod.coverImage ? <img src={selectedMethod.coverImage} alt="" /> : <UploadOutlined />}
                  <input type="file" accept="image/*" onChange={(event) => uploadCover(event.target.files?.[0])} />
                </label>
                <Typography.Title level={2}>{methodTitle(selectedMethod)}</Typography.Title>
                <Typography.Text type={savingText === '保存失败' ? 'danger' : 'secondary'}>{savingText}</Typography.Text>
                <Space>
                  <Button
                    icon={selectedMethod.favorite ? <StarFilled /> : <StarOutlined />}
                    onClick={() => patchMethod({ favorite: !selectedMethod.favorite })}
                  >
                    收藏
                  </Button>
                  <Button danger icon={<DeleteOutlined />} onClick={deleteMethod}>
                    删除功法
                  </Button>
                  <Button onClick={closeDetail}>返回</Button>
                </Space>
              </div>

              <div className="cultivation-form-grid">
                <div>
                  <Section title="基础信息">
                    <Field label="名称" required>
                      <Input value={selectedMethod.name} maxLength={100} onChange={(event) => patchMethod({ name: event.target.value })} />
                    </Field>
                    <Field label="简介" required>
                      <Input.TextArea
                        value={selectedMethod.description}
                        rows={3}
                        maxLength={120}
                        showCount
                        onChange={(event) => patchMethod({ description: event.target.value })}
                      />
                    </Field>
                    <Field label="背景">
                      <Input.TextArea
                        value={selectedMethod.background}
                        rows={3}
                        maxLength={200}
                        showCount
                        onChange={(event) => patchMethod({ background: event.target.value })}
                      />
                    </Field>
                    <Field label="功法类型 / 状态">
                      <div className="cultivation-inline-grid">
                        <Select
                          allowClear
                          value={selectedMethod.type || undefined}
                          placeholder="功法类型"
                          options={methodTypes.map((value) => ({ value, label: value }))}
                          onChange={(value) => patchMethod({ type: value ?? '' })}
                        />
                        <Select
                          allowClear
                          value={selectedMethod.status || undefined}
                          placeholder="状态"
                          options={methodStatuses.map((value) => ({ value, label: value }))}
                          onChange={(value) => patchMethod({ status: value ?? '' })}
                        />
                      </div>
                    </Field>
                    <Field label="体系 / 品阶">
                      <div className="cultivation-inline-grid">
                        <Select
                          allowClear
                          showSearch
                          value={selectedMethod.system || undefined}
                          placeholder="体系"
                          options={systems.map((system) => ({ value: system.name, label: system.name })).filter((option) => option.value)}
                          onChange={(value) => patchMethod({ system: value ?? '' })}
                        />
                        <Select
                          allowClear
                          showSearch
                          value={selectedMethod.grade || undefined}
                          placeholder="品阶"
                          options={gradeOptions.filter((option) => option.value)}
                          onChange={(value) => patchMethod({ grade: value ?? '' })}
                        />
                      </div>
                    </Field>
                    <Field label="属性标签">
                      <div className="cultivation-tag-editor">
                        <Button size="small" icon={<PlusOutlined />} onClick={addTag}>新建标签</Button>
                        <Space size={[6, 6]} wrap>
                          {selectedMethod.tags.map((tag) => (
                            <Tag
                              key={tag}
                              closable
                              onClose={(event) => {
                                event.preventDefault();
                                patchMethod({ tags: selectedMethod.tags.filter((item) => item !== tag) });
                              }}
                            >
                              {tag}
                            </Tag>
                          ))}
                        </Space>
                      </div>
                    </Field>
                  </Section>

                  <Section title="设定内容">
                    <Field label="修炼条件">
                      <div className="cultivation-mini-list">
                        {selectedMethod.conditions.length === 0 && conditionDraft === undefined ? (
                          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无修炼条件" />
                        ) : null}

                        {selectedMethod.conditions.map((condition, index) => (
                          <div className="cultivation-condition-card" key={`${condition}-${index}`}>
                            <span className="cultivation-condition-index">{index + 1}</span>
                            <span>{displayText(condition, '未填写条件')}</span>
                            <Button
                              danger
                              icon={<DeleteOutlined />}
                              onClick={() => patchMethod({ conditions: selectedMethod.conditions.filter((_, itemIndex) => itemIndex !== index) })}
                            />
                          </div>
                        ))}

                        {conditionDraft !== undefined ? (
                          <div className="cultivation-condition-draft">
                            <Input
                              value={conditionDraft}
                              placeholder="修炼条件"
                              onChange={(event) => setConditionDraft(event.target.value)}
                            />
                            <Button type="primary" onClick={saveConditionDraft}>保存</Button>
                            <Button danger onClick={() => setConditionDraft(undefined)}>删除</Button>
                          </div>
                        ) : (
                          <Button icon={<PlusOutlined />} onClick={startConditionDraft}>添加条件</Button>
                        )}
                      </div>
                    </Field>
                    <Field label="功法效果">
                      <Input.TextArea value={selectedMethod.effects} rows={3} maxLength={200} showCount onChange={(event) => patchMethod({ effects: event.target.value })} />
                    </Field>
                    <Field label="代价 / 副作用">
                      <Input.TextArea value={selectedMethod.sideEffects} rows={3} maxLength={200} showCount onChange={(event) => patchMethod({ sideEffects: event.target.value })} />
                    </Field>
                    <Field label="获取方式">
                      <Input.TextArea value={selectedMethod.acquisition} rows={3} maxLength={200} showCount onChange={(event) => patchMethod({ acquisition: event.target.value })} />
                    </Field>
                  </Section>

                  <Section title="排名">
                    <div className="cultivation-mini-list">
                      {selectedMethod.ranks.length === 0 && !rankDraft ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无排名" />
                      ) : null}

                      {selectedMethod.ranks.map((rank) => (
                        <div className="cultivation-rank-card" key={rank.id}>
                          <div className="cultivation-rank-card-head">
                            <strong>{displayText(rank.rankName, '未命名榜单')}</strong>
                            <Button danger icon={<DeleteOutlined />} onClick={() => updateArray('ranks', selectedMethod.ranks.filter((item) => item.id !== rank.id))} />
                          </div>
                          <div className="cultivation-rank-meta">
                            <span>区域：{displayText(rank.region)}</span>
                            <span>排名：{displayText(rank.rank)}</span>
                          </div>
                          {rank.remark ? <p>{rank.remark}</p> : null}
                        </div>
                      ))}

                      {rankDraft ? (
                        <div className="cultivation-rank-draft">
                          <Input value={rankDraft.rankName} placeholder="榜单名称" onChange={(event) => updateRankDraft({ rankName: event.target.value })} />
                          <Input value={rankDraft.region} placeholder="区域" onChange={(event) => updateRankDraft({ region: event.target.value })} />
                          <Input value={rankDraft.rank} placeholder="排名" onChange={(event) => updateRankDraft({ rank: event.target.value })} />
                          <Input value={rankDraft.remark} placeholder="备注" onChange={(event) => updateRankDraft({ remark: event.target.value })} />
                          <Button type="primary" onClick={saveRankDraft}>保存</Button>
                          <Button danger onClick={() => setRankDraft(undefined)}>删除</Button>
                        </div>
                      ) : (
                        <Button icon={<PlusOutlined />} onClick={startRankDraft}>添加排名</Button>
                      )}
                    </div>
                  </Section>
                </div>

                <div>
                  <Section title="所属势力 / 传承信息">
                    <div className="cultivation-heritage-grid">
                      <Input value={selectedMethod.creator} placeholder="创造者" onChange={(event) => patchMethod({ creator: event.target.value })} />
                      <Input value={selectedMethod.firstPractitioner} placeholder="第一任修炼者" onChange={(event) => patchMethod({ firstPractitioner: event.target.value })} />
                      <Input value={selectedMethod.sect} placeholder="所属宗门" onChange={(event) => patchMethod({ sect: event.target.value })} />
                      <Input value={selectedMethod.family} placeholder="所属家族" onChange={(event) => patchMethod({ family: event.target.value })} />
                      <Input value={selectedMethod.region} placeholder="流传区域" onChange={(event) => patchMethod({ region: event.target.value })} />
                      <Input value={selectedMethod.heritageSystem} placeholder="体系" onChange={(event) => patchMethod({ heritageSystem: event.target.value })} />
                      <div className="cultivation-switch-line"><span>是否失传</span><Switch checked={selectedMethod.isLost} onChange={(value) => patchMethod({ isLost: value })} /></div>
                      <div className="cultivation-switch-line"><span>是否禁用</span><Switch checked={selectedMethod.isDisabled} onChange={(value) => patchMethod({ isDisabled: value })} /></div>
                    </div>
                    <div className="cultivation-users-in-heritage">
                      <Typography.Text strong>使用者</Typography.Text>
                      {selectedMethod.users.length === 0 && !userDraft ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无使用者" />
                      ) : null}

                      {selectedMethod.users.map((user) => (
                        <div className="cultivation-user-card" key={user.id}>
                          <span className="cultivation-user-avatar">{displayText(user.name, '?').slice(0, 1)}</span>
                          <span className="cultivation-user-body">
                            <strong>{displayText(user.name, '未命名使用者')}</strong>
                            <small>{displayText(user.stage, '未填写修炼阶段')}</small>
                          </span>
                          <Button danger icon={<DeleteOutlined />} onClick={() => updateArray('users', selectedMethod.users.filter((item) => item.id !== user.id))} />
                        </div>
                      ))}

                      {userDraft ? (
                        <div className="cultivation-user-draft">
                          <Input value={userDraft.name} placeholder="使用者" onChange={(event) => updateUserDraft({ name: event.target.value })} />
                          <Input value={userDraft.stage} placeholder="修炼阶段" onChange={(event) => updateUserDraft({ stage: event.target.value })} />
                          <Button type="primary" onClick={saveUserDraft}>保存</Button>
                          <Button danger onClick={() => setUserDraft(undefined)}>删除</Button>
                        </div>
                      ) : (
                        <Button icon={<PlusOutlined />} onClick={startUserDraft}>添加使用者</Button>
                      )}
                    </div>
                  </Section>

                  <Section title="功法关系">
                    <div className="cultivation-relation-list">
                      {selectedMethod.relations.length === 0 && !relationDraft ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无关系" />
                      ) : null}

                      {selectedMethod.relations.map((relation) => (
                        <div className="cultivation-relation-card" key={relation.id}>
                          <span className="cultivation-relation-node">{relation.left}</span>
                          <span className="cultivation-relation-link">{relation.relation}</span>
                          <span className="cultivation-relation-node">{relation.right}</span>
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() => updateArray('relations', selectedMethod.relations.filter((item) => item.id !== relation.id))}
                          />
                        </div>
                      ))}

                      {relationDraft ? (
                        <div className="cultivation-relation-draft">
                          <Input
                            value={relationDraft.left}
                            placeholder="A：功法 / 属性 / 条件"
                            onChange={(event) => updateRelationDraft({ left: event.target.value })}
                          />
                          <Input
                            value={relationDraft.relation}
                            placeholder="关系"
                            onChange={(event) => updateRelationDraft({ relation: event.target.value })}
                          />
                          <Input
                            value={relationDraft.right}
                            placeholder="B：功法 / 属性 / 结果"
                            onChange={(event) => updateRelationDraft({ right: event.target.value })}
                          />
                          <Button type="primary" onClick={saveRelationDraft}>保存</Button>
                          <Button danger onClick={() => setRelationDraft(undefined)}>删除</Button>
                        </div>
                      ) : (
                        <Button icon={<PlusOutlined />} onClick={startRelationDraft}>添加关系</Button>
                      )}
                    </div>
                  </Section>

                  <Section title="自定义字段">
                    <div className="cultivation-mini-list">
                      {selectedMethod.customFields.length === 0 && !customFieldDraft ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无自定义字段" />
                      ) : null}

                      {selectedMethod.customFields.map((field) => (
                        <div className="cultivation-field-card" key={field.id}>
                          <span>{displayText(field.fieldName, '未命名字段')}</span>
                          <strong>{displayText(field.fieldValue)}</strong>
                          <Button danger icon={<DeleteOutlined />} onClick={() => updateArray('customFields', selectedMethod.customFields.filter((item) => item.id !== field.id))} />
                        </div>
                      ))}

                      {customFieldDraft ? (
                        <div className="cultivation-custom-field-draft">
                          <Input value={customFieldDraft.fieldName} placeholder="字段名" onChange={(event) => updateCustomFieldDraft({ fieldName: event.target.value })} />
                          <Input value={customFieldDraft.fieldValue} placeholder="字段值" onChange={(event) => updateCustomFieldDraft({ fieldValue: event.target.value })} />
                          <Button type="primary" onClick={saveCustomFieldDraft}>保存</Button>
                          <Button danger onClick={() => setCustomFieldDraft(undefined)}>删除</Button>
                        </div>
                      ) : (
                        <Button icon={<PlusOutlined />} onClick={startCustomFieldDraft}>添加自定义字段</Button>
                      )}
                    </div>
                  </Section>

                  <Section title="备注">
                    <Input.TextArea value={selectedMethod.remark} rows={5} maxLength={200} showCount onChange={(event) => patchMethod({ remark: event.target.value })} />
                  </Section>
                </div>
              </div>

              <section className="cultivation-stage-section">
                <div className="cultivation-stage-top">
                  <div>
                    <Typography.Title level={3}>阶段</Typography.Title>
                    <Typography.Text type="secondary">单独记录功法不同阶段的修炼要求、效果、瓶颈与突破方式</Typography.Text>
                  </div>
                  {!stageDraft ? (
                    <Button type="primary" icon={<PlusOutlined />} onClick={startStageDraft}>添加阶段</Button>
                  ) : null}
                </div>

                {stageDraft ? (
                  <div className="cultivation-stage-draft">
                    <div className="cultivation-stage-draft-grid">
                      <Field label="阶段名称">
                        <Input value={stageDraft.name} placeholder="阶段名称" onChange={(event) => updateStageDraft({ name: event.target.value })} />
                      </Field>
                      <Field label="对应境界">
                        <Input value={stageDraft.realm} placeholder="对应境界" onChange={(event) => updateStageDraft({ realm: event.target.value })} />
                      </Field>
                      <Field label="该阶段修炼要求">
                        <Input.TextArea rows={3} value={stageDraft.requirement} placeholder="修炼要求" onChange={(event) => updateStageDraft({ requirement: event.target.value })} />
                      </Field>
                      <Field label="该阶段效果">
                        <Input.TextArea rows={3} value={stageDraft.effect} placeholder="阶段效果" onChange={(event) => updateStageDraft({ effect: event.target.value })} />
                      </Field>
                      <Field label="瓶颈">
                        <Input.TextArea rows={3} value={stageDraft.bottleneck} placeholder="瓶颈" onChange={(event) => updateStageDraft({ bottleneck: event.target.value })} />
                      </Field>
                      <Field label="突破方式">
                        <Input.TextArea rows={3} value={stageDraft.breakthrough} placeholder="突破方式" onChange={(event) => updateStageDraft({ breakthrough: event.target.value })} />
                      </Field>
                      <Field label="备注">
                        <Input.TextArea rows={3} value={stageDraft.remark} placeholder="备注" onChange={(event) => updateStageDraft({ remark: event.target.value })} />
                      </Field>
                    </div>
                    <div className="cultivation-stage-draft-actions">
                      <Button type="primary" onClick={saveStageDraft}>保存阶段</Button>
                      <Button danger onClick={() => setStageDraft(undefined)}>删除</Button>
                    </div>
                  </div>
                ) : null}

                {sortedStages.length === 0 && !stageDraft ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无阶段" />
                ) : (
                  <div className="cultivation-stage-workspace">
                    <div className="cultivation-stage-name-row">
                      {sortedStages.map((stage, index) => (
                        <button
                          className={stage.id === activeStage?.id ? 'cultivation-stage-name-tab active' : 'cultivation-stage-name-tab'}
                          key={stage.id}
                          type="button"
                          onClick={() => setActiveStageId(stage.id)}
                        >
                          {displayText(stage.name, `阶段${index + 1}`)}
                        </button>
                      ))}
                    </div>

                    {activeStage ? (
                      <article className="cultivation-stage-panel">
                        <div className="cultivation-stage-panel-head">
                          <div>
                            <span>当前阶段</span>
                            <strong>{displayText(activeStage.name, '未命名阶段')}</strong>
                          </div>
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() => deleteStage(activeStage.id)}
                          >
                            删除阶段
                          </Button>
                        </div>
                        <div className="cultivation-stage-info-grid">
                          <div>
                            <span>对应境界</span>
                            <strong>{displayText(activeStage.realm)}</strong>
                          </div>
                          <div>
                            <span>修炼要求</span>
                            <strong>{displayText(activeStage.requirement)}</strong>
                          </div>
                          <div>
                            <span>阶段效果</span>
                            <strong>{displayText(activeStage.effect)}</strong>
                          </div>
                          <div>
                            <span>瓶颈</span>
                            <strong>{displayText(activeStage.bottleneck)}</strong>
                          </div>
                          <div>
                            <span>突破方式</span>
                            <strong>{displayText(activeStage.breakthrough)}</strong>
                          </div>
                          <div>
                            <span>备注</span>
                            <strong>{displayText(activeStage.remark)}</strong>
                          </div>
                        </div>
                      </article>
                    ) : null}
                  </div>
                )}
              </section>
            </div>
          </section>
        ) : (
          <section className="cultivation-detail-panel placeholder">
            <Empty description="选择一个功法，或点击新建功法" />
          </section>
        )}
      </main>

      <SystemManagerModal
        open={systemModalOpen}
        systems={systems}
        onClose={() => setSystemModalOpen(false)}
        onSave={(nextSystems) => void saveSystems(nextSystems)}
      />
    </section>
  );
}

