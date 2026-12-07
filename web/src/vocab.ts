import { AfterMode } from './api'

/** One name per concept, used by the cards, the Start strip, the summaries and the guide. */
export const AFTER_MODE_NAME: Record<AfterMode, string> = {
  video: 'Keep video',
  video_stack: 'Video + stack',
  stack_only: 'Stack only',
  best_frames: 'Best frames + stack',
}
