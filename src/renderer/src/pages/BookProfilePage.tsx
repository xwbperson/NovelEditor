import { SearchReady } from '../features/writing/useSearchFocus';
import { forwardRef } from 'react';
import { AutoComplete, Button, Empty, Input, Modal, Select, Spin, Typography } from 'antd';
import {
  BookOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined,
  TagsOutlined
} from '@ant-design/icons';

import {
  useBookProfile,
  type BookProfilePageHandle,
  type BookProfilePageProps,
  NOVEL_TYPE_OPTIONS,
  WRITING_STATUS_OPTIONS,
  SAVE_STATUS_LABELS
} from '../features/profile/useBookProfile';
export type { BookProfilePageHandle };
export const BookProfilePage = forwardRef<BookProfilePageHandle, BookProfilePageProps>(
  function BookProfilePage(props, ref): JSX.Element {
    const {
      profile,
      activeTab,
      setActiveTab,
      loading,
      infoDraft,
      selectedCategoryId,
      selectedEntryId,
      entryDraft,
      searchQuery,
      setSearchQuery,
      categoryModalOpen,
      setCategoryModalOpen,
      categoryName,
      setCategoryName,
      focusNewEntry, creatingEntry, entryModalOpen,
      setEntryModalOpen,
      entryTitle,
      setEntryTitle,
      entryCategoryId,
      setEntryCategoryId,
      saveInfo,
      saveEntry,
      patchInfo,
      patchEntry,
      uploadCover,
      selectCategory,
      selectEntry,
      createCategory,
      deleteCategory,
      openEntryModal,
      createEntry,
      deleteEntry,
      filteredCategories,
      activeSaveStatus
    } = useBookProfile(props, ref);
    if (loading || !profile || !infoDraft) {
      return (
        <section className="workspace-module-pane book-profile-page is-loading">
          <Spin size="large" />
        </section>
      );
    }

    return (
      <section className="workspace-module-pane book-profile-page">
        <header className="book-profile-header">
          <div>
            <Typography.Text className="book-profile-kicker">BOOK PROFILE</Typography.Text>
            <Typography.Title level={2}>作品资料</Typography.Title>
            <Typography.Text type="secondary">管理作品定位、简介与整本书的世界观设定</Typography.Text>
          </div>
          <div className={`book-profile-save-state status-${activeSaveStatus}`}>
            <CheckCircleOutlined />
            <span>{SAVE_STATUS_LABELS[activeSaveStatus]}</span>
            <Button
              icon={<SaveOutlined />}
              loading={activeSaveStatus === 'saving'}
              onClick={() => void (activeTab === 'info' ? saveInfo() : saveEntry())}
            >
              保存
            </Button>
          </div>
        </header>

        <nav className="book-profile-tabs" aria-label="作品资料视图">
          <button
            className={activeTab === 'info' ? 'active' : ''}
            type="button"
            onClick={() => setActiveTab('info')}
          >
            <BookOutlined />
            作品信息
          </button>
          <button
            className={activeTab === 'worldview' ? 'active' : ''}
            type="button"
            onClick={() => setActiveTab('worldview')}
          >
            <GlobalOutlined />
            世界观
          </button>
        </nav>

        {activeTab === 'info' ? (
          <div className="book-profile-info-scroll" data-result-id={infoDraft.projectId}>
            <SearchReady type="profile" id={infoDraft.projectId} />
            <section className="book-profile-info-band">
              <div className="book-profile-cover-column">
                <label
                  className={
                    infoDraft.coverImage ? 'book-profile-cover-uploader has-image' : 'book-profile-cover-uploader'
                  }
                >
                  {infoDraft.coverImage ? (
                    <img src={infoDraft.coverImage} alt="" />
                  ) : (
                    <span>{infoDraft.name.slice(0, 1) || '书'}</span>
                  )}
                  <input type="file" accept="image/*" onChange={(event) => uploadCover(event.target.files?.[0])} />
                </label>
                <Typography.Text strong>{infoDraft.name || '未命名作品'}</Typography.Text>
                <Typography.Text type="secondary">{infoDraft.author || '未填写作者'}</Typography.Text>
                {infoDraft.coverImage ? (
                  <Button size="small" danger onClick={() => patchInfo({ coverImage: null })}>
                    清除封面
                  </Button>
                ) : null}
              </div>

              <div className="book-profile-basic-fields">
                <label>
                  <span>书名</span>
                  <Input
                    value={infoDraft.name}
                    maxLength={80}
                    status={!infoDraft.name.trim() ? 'error' : undefined}
                    onChange={(event) => patchInfo({ name: event.target.value })}
                    onBlur={() => void saveInfo()}
                  />
                </label>
                <label>
                  <span>作者 / 笔名</span>
                  <Input
                    value={infoDraft.author}
                    maxLength={80}
                    onChange={(event) => patchInfo({ author: event.target.value })}
                    onBlur={() => void saveInfo()}
                  />
                </label>
                <label>
                  <span>小说类型</span>
                  <AutoComplete
                    value={infoDraft.novelType}
                    options={NOVEL_TYPE_OPTIONS}
                    placeholder="选择或输入类型"
                    onChange={(value) => patchInfo({ novelType: value })}
                    onBlur={() => void saveInfo()}
                  />
                </label>
                <label>
                  <span>创作状态</span>
                  <Select
                    value={infoDraft.writingStatus}
                    options={WRITING_STATUS_OPTIONS}
                    onChange={(value) => patchInfo({ writingStatus: value })}
                  />
                </label>
                <label className="book-profile-field-wide">
                  <span>小说标签</span>
                  <Select
                    mode="tags"
                    value={infoDraft.tags}
                    tokenSeparators={[',', '，']}
                    maxTagCount="responsive"
                    placeholder="输入标签后按回车"
                    suffixIcon={<TagsOutlined />}
                    onChange={(tags) => patchInfo({ tags })}
                    onBlur={() => void saveInfo()}
                  />
                </label>
              </div>
            </section>

            <section className="book-profile-writing-fields">
              <label>
                <span className="book-profile-field-heading">
                  <FileTextOutlined />
                  小说简介
                </span>
                <Input.TextArea
                  value={infoDraft.synopsis}
                  rows={7}
                  maxLength={2000}
                  showCount
                  placeholder="概括主角、核心矛盾、故事目标与作品吸引力"
                  onChange={(event) => patchInfo({ synopsis: event.target.value })}
                  onBlur={() => void saveInfo()}
                />
              </label>
              <label>
                <span className="book-profile-field-heading">
                  <BookOutlined />
                  作者备注
                </span>
                <Input.TextArea
                  value={infoDraft.description}
                  rows={7}
                  maxLength={3000}
                  showCount
                  placeholder="记录创作方向、读者定位、投稿计划或内部提醒"
                  onChange={(event) => patchInfo({ description: event.target.value })}
                  onBlur={() => void saveInfo()}
                />
              </label>
            </section>
          </div>
        ) : (
          <div className="worldview-workspace">
            <aside className="worldview-directory">
              <div className="worldview-directory-head">
                <div>
                  <Typography.Text strong>世界观目录</Typography.Text>
                  <Typography.Text type="secondary">
                    {profile.categories.reduce((total, category) => total + category.entries.length, 0)} 个条目
                  </Typography.Text>
                </div>
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  value={searchQuery}
                  placeholder="搜索设定"
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>

              <div className="worldview-category-list">
                {filteredCategories.map((category) => (
                  <div
                    className={
                      category.id === selectedCategoryId ? 'worldview-category active' : 'worldview-category'
                    }
                    key={category.id}
                  >
                    <div className="worldview-category-row">
                      <button type="button" onClick={() => void selectCategory(category)}>
                        <FolderOpenOutlined />
                        <span>{category.name}</span>
                        <small>{category.entries.length}</small>
                      </button>
                      {!category.isBuiltin ? (
                        <Button
                          type="text"
                          danger
                          size="small"
                          icon={<DeleteOutlined />}
                          onClick={() => deleteCategory(category)}
                        />
                      ) : null}
                    </div>
                    {category.id === selectedCategoryId ? (
                      <div className="worldview-entry-list">
                        {category.entries.map((entry) => (
                          <button
                            className={entry.id === selectedEntryId ? 'active' : ''}
                            key={entry.id}
                            type="button"
                            onClick={() => void selectEntry(entry)}
                          >
                            {entry.title}
                          </button>
                        ))}
                        {category.entries.length === 0 ? (
                          <Typography.Text type="secondary">暂无条目</Typography.Text>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="worldview-directory-actions">
                <Button type="primary" icon={<PlusOutlined />} block onClick={() => openEntryModal()}>
                  新建条目
                </Button>
                <Button icon={<PlusOutlined />} block onClick={() => setCategoryModalOpen(true)}>
                  自定义分类
                </Button>
              </div>
            </aside>

            <main className="worldview-detail-pane">
              {!entryDraft ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择或新建一个世界观条目">
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => openEntryModal()}>
                    新建条目
                  </Button>
                </Empty>
              ) : (
                <>
                  <header className="worldview-detail-head">
                    <div>
                      <Typography.Text type="secondary">
                        {profile.categories.find((category) => category.id === entryDraft.categoryId)?.name}
                      </Typography.Text>
                      <Typography.Title level={3}>{entryDraft.title || '未命名条目'}</Typography.Title>
                    </div>
                    <Button danger icon={<DeleteOutlined />} onClick={deleteEntry}>
                      删除
                    </Button>
                  </header>

                  <div className="worldview-detail-scroll" data-result-id={entryDraft?.id}>
                    <SearchReady type="worldview" id={entryDraft?.id} />
                    <div className="worldview-detail-fields">
                      <label>
                        <span>条目标题</span>
                        <Input
                          value={entryDraft.title}
                          maxLength={120}
                          status={!entryDraft.title.trim() ? 'error' : undefined}
                          onChange={(event) => patchEntry({ title: event.target.value })}
                          onBlur={() => void saveEntry()}
                        />
                      </label>
                      <label>
                        <span>所属分类</span>
                        <Select
                          value={entryDraft.categoryId}
                          options={profile.categories.map((category) => ({
                            value: category.id,
                            label: category.name
                          }))}
                          onChange={(categoryId) => patchEntry({ categoryId })}
                        />
                      </label>
                      <label className="worldview-field-wide">
                        <span>摘要</span>
                        <Input
                          value={entryDraft.summary}
                          maxLength={300}
                          placeholder="用一句话说明这项设定"
                          onChange={(event) => patchEntry({ summary: event.target.value })}
                          onBlur={() => void saveEntry()}
                        />
                      </label>
                      <label className="worldview-field-wide">
                        <span>标签</span>
                        <Select
                          mode="tags"
                          value={entryDraft.tags}
                          tokenSeparators={[',', '，']}
                          maxTagCount="responsive"
                          placeholder="输入标签后按回车"
                          onChange={(tags) => patchEntry({ tags })}
                          onBlur={() => void saveEntry()}
                        />
                      </label>
                      <label className="worldview-field-wide">
                        <span>详细设定</span>
                        <Input.TextArea
                          className="worldview-content-input"
                          value={entryDraft.content}
                          maxLength={12000}
                          showCount
                          placeholder="记录规则、历史、边界、影响与例外"
                          onChange={(event) => patchEntry({ content: event.target.value })}
                          onBlur={() => void saveEntry()}
                        />
                      </label>
                      <label className="worldview-field-wide">
                        <span>作者备注</span>
                        <Input.TextArea
                          value={entryDraft.authorNote}
                          rows={4}
                          maxLength={3000}
                          showCount
                          placeholder="记录用途、限制或后续补充方向"
                          onChange={(event) => patchEntry({ authorNote: event.target.value })}
                          onBlur={() => void saveEntry()}
                        />
                      </label>
                    </div>
                  </div>
                </>
              )}
            </main>
          </div>
        )}

        <Modal
          title="添加自定义分类"
          open={categoryModalOpen}
          okText="添加"
          cancelText="取消"
          okButtonProps={{ disabled: !categoryName.trim() }}
          onOk={() => void createCategory()}
          onCancel={() => {
            setCategoryModalOpen(false);
            setCategoryName('');
          }}
        >
          <Input
            autoFocus
            value={categoryName}
            maxLength={40}
            placeholder="分类名称"
            onChange={(event) => setCategoryName(event.target.value)}
            onPressEnter={() => void createCategory()}
          />
        </Modal>

        <Modal
          title="新建世界观条目"
          open={entryModalOpen}
          confirmLoading={creatingEntry}
          destroyOnHidden
          focusTriggerAfterClose={false}
          afterClose={() => {
            if (!focusNewEntry.current) return;
            focusNewEntry.current = false;
            document.querySelector<HTMLTextAreaElement>('textarea.worldview-content-input, .worldview-content-input textarea')?.focus();
          }}
          okText="创建"
          cancelText="取消"
          okButtonProps={{ disabled: !entryTitle.trim() || !entryCategoryId }}
          onOk={() => void createEntry()}
          onCancel={() => !creatingEntry && setEntryModalOpen(false)}
        >
          <div className="worldview-create-form">
            <label>
              <span>条目标题</span>
              <Input
                autoFocus
                value={entryTitle}
                maxLength={120}
                onChange={(event) => setEntryTitle(event.target.value)}
                onPressEnter={(e) => { if (!e.nativeEvent.isComposing && e.keyCode !== 229) void createEntry(); }}
              />
            </label>
            <label>
              <span>所属分类</span>
              <Select
                value={entryCategoryId}
                options={profile.categories.map((category) => ({
                  value: category.id,
                  label: category.name
                }))}
                onChange={setEntryCategoryId}
              />
            </label>
          </div>
        </Modal>
      </section>
    );
  }
);
