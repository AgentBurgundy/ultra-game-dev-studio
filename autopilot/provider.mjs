import { spawn } from 'node:child_process'

// Docker supplies Magnitude's existing network key to curl by name. Never pass
// its value in argv, print HTTP responses on failure or follow redirects.
async function api(url, body, signal, auth) {
  signal.throwIfAborted()
  const args = ['-q', '--silent', '--fail', '--max-time', '75', '--connect-timeout', '6',
    '--max-filesize', '1048576', '--proto', '=http,https', '--noproxy', '*']
  if (auth) args.push('--variable', '%MAGNITUDE_NETWORK_KEY',
    '--expand-header', 'Authorization: Bearer {{MAGNITUDE_NETWORK_KEY}}')
  if (body) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-')
  return new Promise((resolve, reject) => {
    const curl = spawn('curl', [...args, url], { signal, stdio: ['pipe', 'pipe', 'ignore'] })
    const chunks = []
    let size = 0
    curl.stdin.on('error', () => {}) // An early connection failure can close stdin.
    curl.stdin.end(body ? JSON.stringify(body) : '')
    curl.stdout.on('data', bytes => {
      size += bytes.length
      if (size > 1048576) curl.kill()
      else chunks.push(bytes)
    })
    curl.on('error', () => reject(new Error('Could not start inference request.')))
    curl.on('close', code => {
      if (code !== 0) return reject(new Error('Local inference request failed. Check model service and access.'))
      try { resolve(JSON.parse(Buffer.concat(chunks))) }
      catch { reject(new Error('Unexpected response from local inference.')) }
    })
  })
}

export async function connect(signal, request = api, config = process.env) {
  const ollama = Boolean(config.OLLAMA_URL)
  const root = ollama ? config.OLLAMA_URL.replace(/\/+$/, '') : 'http://magnitude:10100/inference/v1'
  const get = (path, body) => request(root + path, body, signal, !ollama)
  const list = await get(ollama ? '/api/tags' : '/models')
  const models = ollama ? list.models : list.data
  // Never fall back to a different (possibly much larger) model.
  const terms = name => name.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean)
  const search = terms(config.MODEL_MATCH || 'LFM3 1.7B')
  const match = search.length && models?.find(m => {
    const words = terms([m.name, m.id].join(' '))
    return search.every(word => words.includes(word))
  })
  if (!match) throw new Error('Selected model is unavailable. Check MODEL_MATCH and the installed models.')
  const model = ollama ? match.name : match.id
  const answer = async (messages, limit, schema) => {
    const payload = ollama
      ? { model, messages, stream: false, keep_alive: '15m', format: schema,
          options: { temperature: 0.35, num_predict: limit } }
      : { model, messages, stream: false, temperature: 0.35, max_tokens: limit,
          ...(match.reasoning?.supported_efforts?.includes('none') ? { reasoning_effort: 'none' } : {}),
          response_format: schema && { type: 'json_schema', json_schema: { name: 'game_tool', strict: true, schema } } }
    const result = await get(ollama ? '/api/chat' : '/chat/completions', payload)
    const text = ollama ? result.message?.content : result.choices?.[0]?.message?.content
    if (!text || typeof text !== 'string') throw Error('No model response.')
    return text
  }
  return {
    name: (match.name || model).slice(0, 120),
    write(system, prompt) {
      return answer([{ role: 'system', content: system }, { role: 'user', content: prompt }], 2600)
    },
    async ask(prompt, schema, limit = 180) {
      const messages = [
        { role: 'system', content: 'You are a game designer. Use the requested tool. Output only the JSON arguments matching the schema.' },
        { role: 'user', content: prompt },
      ]
      const text = await answer(messages, limit, schema)
      try { return JSON.parse(text) }
      catch { throw new Error('Model returned invalid tool arguments.') }
    },
  }
}
