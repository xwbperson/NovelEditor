import { useSectionSave } from '../writing/useSectionSave';
import { useRestoreDraft } from '../recovery/useFormJournal';
import type { FormInstance } from 'antd';
import type { TimelineEvent } from '@shared/types/domain';
import { eventLaneId, eventLaneSide, getTimelineLaneName } from './layout';
export type TimelineFormValue = {
  title: string;
  storyTimeLabel?: string;
  laneName?: string;
  linkedChapterIds?: string[];
  description?: string;
};
export function useTimelineForm(
  projectId: string,
  detailEvent: TimelineEvent | undefined,
  form: FormInstance<TimelineFormValue>,
  setEvents: React.Dispatch<React.SetStateAction<TimelineEvent[]>>
) {
  const detailEventId = detailEvent?.id;
  const autosave = useSectionSave(detailEventId, '时间线', async (latest) => {
    const targetEvent = detailEvent;
    if (!targetEvent) return;
    const value = await form.validateFields();
    const title = value.title?.trim();
    if (!title) throw new Error('事件标题不能为空');
    const laneName = value.laneName?.trim() || getTimelineLaneName(targetEvent);
    const result = await window.novelWorkshop.timeline.update({
      projectId,
      eventId: targetEvent.id,
      title,
      storyTimeLabel: value.storyTimeLabel,
      linkedChapterIds: value.linkedChapterIds ?? [],
      description: value.description,
      laneId: eventLaneId(targetEvent),
      laneSide: eventLaneSide(targetEvent),
      laneOrder: targetEvent.laneOrder,
      laneName,
      anchorEventId: targetEvent.anchorEventId ?? null,
      returnEventId: targetEvent.returnEventId ?? null
    });

    if (!result.ok) throw new Error(result.error.message);
    if (!latest()) return;
    setEvents((items) =>
      items.map((item) => {
        if (item.id === result.data.id) return result.data;
        return eventLaneId(item) === eventLaneId(result.data) ? { ...item, laneName: result.data.laneName } : item;
      })
    );
  });

  useRestoreDraft<TimelineFormValue>('时间线', detailEventId, (data) => {
    form.setFieldsValue(data);
    autosave.stage(data);
  });
  return autosave;
}
