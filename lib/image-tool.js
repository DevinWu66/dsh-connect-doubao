/**
 * Text-to-image through the same endpoint the chat uses.
 *
 * Doubao has no separate generation API for this account tier: the web client
 * sends a normal /chat/completion turn whose `ext.input_skill` names the image
 * skill, and the reply carries a 2074 creation block instead of prose. That is
 * why the tool is a thin wrapper over the chat call rather than a second
 * protocol — and why the prompt only gets a `生成图片：` prefix, never a
 * sentence of instructions: extra wording is read as part of the picture.
 *
 * @module dsh-connect-doubao/image-tool
 */
import { randomUUID } from 'node:crypto'
import { buildHeaders, buildUrl, collectBlocks, parseFrames } from './api.js'
import { CHAT_ENDPOINT } from './paths.js'

const IMAGE_SKILL = 3
const IMAGE_KEY = 'image-gen'

function imagePrompt(prompt) {
  if (/^\s*(生成图片|生成一张|画一张|画个|绘制)/.test(prompt)) return prompt
  return '生成图片：' + prompt
}

/**
 * One image turn.
 * @param {object} credentials sealed session
 * @param {string} prompt what to draw
 * @param {AbortSignal} [signal]
 * @returns {Promise<{images: string[], reply: string}>}
 */
export async function drawImage(credentials, prompt, signal) {
  const localMessageId = randomUUID()
  const taskParam = { server_do_compare: true }
  const body = {
    messages: [{
      local_message_id: localMessageId,
      message_status: 0,
      content_block: [{
        block_type: 10000,
        block_id: randomUUID(),
        parent_id: '',
        meta_info: [],
        append_fields: [],
        content: { text_block: { text: imagePrompt(prompt), icon_url: '', icon_url_dark: '', summary: '' }, pc_event_block: '' }
      }]
    }],
    option: {
      send_message_scene: '', create_time_ms: Date.now(), collect_id: '', is_audio: false,
      answer_with_suggest: false, agent_mode: 2, tts_switch: false, need_deep_think: 0,
      click_clear_context: false, from_suggest: false, is_regen: false, is_replace: false,
      is_from_click_option: false, is_from_click_softlink: false, disable_sse_cache: false,
      select_text_action: '', is_select_text: false, resend_for_regen: false, scene_type: 0,
      unique_key: randomUUID(), start_seq: 0, need_create_conversation: true,
      conversation_init_option: { need_ack_conversation: true },
      conversation_init_ext: { model_item_key: IMAGE_KEY, reasoning_effort: '3', mode_id: '1' },
      regen_query_id: [], edit_query_id: [], regen_instruction: '', no_replace_for_regen: false,
      message_from: 0, shared_app_name: '', shared_app_id: '',
      sse_recv_event_options: { support_chunk_delta: true }, support_lazy_fetch_stream: true,
      is_ai_playground: false, is_old_user: true, general_task_param: taskParam,
      recovery_option: { is_recovery: false, req_create_time_sec: Math.floor(Date.now() / 1000), append_sse_event_scene: 0 },
      message_storage_type: 0, related_deleted_message_ids: {}, connector_info_list: [],
      model_config: { model_item_key: IMAGE_KEY, model_extra_params: {}, reasoning_effort: 3 },
      aggregate_params: { mention_skill_list: '[]', mention_plugin_list: '[]', mention_ext: '[{}]', conversation_mode: '', mode_id: '1', model_item_key: IMAGE_KEY, agent_mode: '2', reasoning_effort: '3', provider_id: '' }
    },
    client_meta: {
      local_conversation_id: 'local_' + randomUUID(), conversation_id: '', bot_id: '7338286299411103781',
      last_section_id: '', last_message_index: null,
      local_permissions: [{ permission_name: 'ACCESS_COARSE_LOCATION', status: 1 }]
    },
    user_context: [],
    ext: {
      agent_mode: '2', use_deep_think: '0', sub_conv_firstmet_type: '1',
      general_task_param: JSON.stringify(taskParam), collection_id: '', is_finish: '1',
      conversation_init_option: JSON.stringify({ need_ack_conversation: true }),
      commerce_credit_config_enable: '0',
      input_skill: JSON.stringify({ skill_id: String(IMAGE_SKILL), skill_type: IMAGE_SKILL, variables: {} })
    }
  }
  const response = await fetch(buildUrl(CHAT_ENDPOINT, credentials), {
    method: 'POST',
    headers: buildHeaders(credentials),
    body: JSON.stringify(body),
    signal
  })
  if (!response.ok) throw new Error('豆包生图 HTTP ' + response.status)
  const text = await response.text()
  const { frames } = parseFrames(text)
  const acc = { answer: [], thinking: [], images: [] }
  const state = { thinkingIds: new Set() }
  for (const frame of frames) {
    if (frame.data === '') continue
    let value
    try { value = JSON.parse(frame.data) } catch { continue }
    if (frame.event === 'STREAM_ERROR') throw new Error('豆包生图失败：' + String(value?.error_msg ?? value?.error_code))
    if (frame.event === 'STREAM_MSG_NOTIFY') collectBlocks(value?.content?.content_block ?? value?.content, acc, state)
    if (frame.event === 'STREAM_CHUNK') {
      for (const op of value?.patch_op ?? []) {
        if (op?.patch_object !== 1) continue
        collectBlocks(op?.patch_value?.content_block, acc, state)
      }
    }
  }
  return { images: acc.images.map((entry) => entry.url), reply: acc.answer.join('') }
}
