type Flush = () => Promise<void>;

// A section can stage another body revision while its own write is in flight.
export async function saveWorkbench(
  saveProfile: () => Promise<boolean> | undefined,
  saveBody: Flush,
  flushSections: Flush
) {
  if ((await saveProfile()) === false) throw new Error('作品资料保存失败，请检查表单后重试');
  await saveBody();
  await flushSections();
  await saveBody();
}
