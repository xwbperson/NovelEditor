import { useEffect } from 'react';
import { Button, Form, Input, Modal, Typography } from 'antd';

export type ProjectProfileValue = {
  name: string;
  author?: string;
  description?: string;
  coverImage?: string | null;
};

type ProjectProfileModalProps = {
  open: boolean;
  title: string;
  okText: string;
  confirmLoading?: boolean;
  initialValue?: ProjectProfileValue;
  onSubmit: (value: ProjectProfileValue) => Promise<void>;
  onCancel: () => void;
};

export function ProjectProfileModal({
  open,
  title,
  okText,
  confirmLoading,
  initialValue,
  onSubmit,
  onCancel
}: ProjectProfileModalProps): JSX.Element {
  const [form] = Form.useForm<ProjectProfileValue>();
  const coverImage = Form.useWatch('coverImage', form);
  const name = Form.useWatch('name', form);

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        name: initialValue?.name ?? '',
        author: initialValue?.author ?? '',
        description: initialValue?.description ?? '',
        coverImage: initialValue?.coverImage ?? undefined
      });
    }
  }, [form, initialValue, open]);

  const uploadCover = (file?: File): void => {
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        form.setFieldValue('coverImage', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const submit = async (): Promise<void> => {
    const value = await form.validateFields();
    await onSubmit({
      name: value.name,
      author: value.author,
      description: value.description,
      coverImage: value.coverImage ?? null
    });
  };

  return (
    <Modal
      title={title}
      open={open}
      okText={okText}
      cancelText="取消"
      confirmLoading={confirmLoading}
      onOk={() => void submit()}
      onCancel={onCancel}
      destroyOnClose
    >
      <Form form={form} layout="vertical">
        <Form.Item name="coverImage" hidden>
          <Input />
        </Form.Item>

        <div className="project-profile-cover-row">
          <label className={coverImage ? 'project-profile-cover-uploader has-image' : 'project-profile-cover-uploader'}>
            {coverImage ? (
              <img src={coverImage} alt="" />
            ) : (
              <>
                <span className="project-profile-cover-initial">{(name || '书').slice(0, 1)}</span>
                <span className="project-profile-upload-copy">
                  <strong>点击上传封面</strong>
                </span>
              </>
            )}
            <input type="file" accept="image/*" onChange={(event) => uploadCover(event.target.files?.[0])} />
          </label>
          <div>
            <Typography.Text strong>项目封面</Typography.Text>
            <Typography.Paragraph type="secondary">点击封面上传图片；不上传则使用默认封面。</Typography.Paragraph>
            {coverImage ? (
              <Button size="small" onClick={() => form.setFieldValue('coverImage', undefined)}>
                清除封面
              </Button>
            ) : (
              <Typography.Text type="secondary">点击左侧封面上传</Typography.Text>
            )}
          </div>
        </div>

        <Form.Item name="name" label="书名" rules={[{ required: true, message: '请输入书名' }]}>
          <Input autoFocus maxLength={80} />
        </Form.Item>
        <Form.Item name="author" label="作者名">
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item name="description" label="备注">
          <Input.TextArea rows={4} maxLength={500} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
