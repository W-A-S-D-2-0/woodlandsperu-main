import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../../shared/api/chat'
import { chatToken } from '../../../shared/api/chat'
import { createChatToken, isResumable, lastMessageId, loadChatToken, loadResumable, rememberResumable, messageTime, formatSizes, parseBody, photoForModel, typedLength, mergeMessages, splitFlowFooter, startsNewConversation, statusNotice, trailingWarnings, transientMessages, isPlainText, parseRich, chatImage, flowChips, parseProductRows, withoutProductRows, quantityOptions, orderCardMessage, predictChips, numberedOptions, optionChips, resolveNumberReply, parsePaymentRequest, parseDataRequest, withoutDataInstructions, checkCustomerForm, customerFormMessage, parseFormMessage, parseOrderSummary } from './chat-logic'
import { depositRequestText, paymentChoiceText, paymentRequestText } from '../../content/payment'

describe('resumen del pedido como tarjeta', () => {
  const summary = [
    'Este es tu pedido:',
    '',
    '• 1 × Pishcota · Estándar · 60*26*2 — S/ 225.00 (grabado: «Woodland» · esquina inferior izquierda)',
    '• 2 × Moshaco · Large · 65*46*4 — S/ 778.00',
    '',
    'Subtotal: S/ 1003.00',
    'IGV (18 %): S/ 180.54',
    'Total a pagar: S/ 1183.54',
    '',
    'A nombre de: Lorena (Acme SAC · RUC 20601234565) · lorena@correo.com · 987654321',
    'Entrega en: Jr. Lima 123, Cercado de Lima',
    '',
    paymentChoiceText(),
    'Al elegir, registro tu pedido. ¿Falta algo? Escribe «agregar otra tabla».',
  ].join('\n')

  it('lee las tablas, el desglose con IGV, los datos y deja la pregunta de pago corta', () => {
    expect(parseOrderSummary(summary)).toEqual({
      items: [
        { quantity: '1', label: 'Pishcota · Estándar · 60*26*2', price: 'S/ 225.00', engraving: 'grabado: «Woodland» · esquina inferior izquierda' },
        { quantity: '2', label: 'Moshaco · Large · 65*46*4', price: 'S/ 778.00', engraving: null },
      ],
      totals: [
        { label: 'Subtotal', amount: 'S/ 1003.00' },
        { label: 'IGV (18 %)', amount: 'S/ 180.54' },
        { label: 'Total a pagar', amount: 'S/ 1183.54' },
      ],
      note: null,
      who: 'Lorena (Acme SAC · RUC 20601234565) · lorena@correo.com · 987654321',
      address: 'Jr. Lima 123, Cercado de Lima',
      paysNow: true,
      rest: '',
    })
  })

  it('sin precio guarda la frase del equipo, y otro mensaje no es un resumen', () => {
    const quote = summary.replace(/Subtotal[\s\S]*?S\/ 1183\.54/, 'Hay productos sin precio publicado: lo registro y el equipo confirma el precio final.')
    expect(parseOrderSummary(quote)).toMatchObject({ totals: [], note: 'Hay productos sin precio publicado: lo registro y el equipo confirma el precio final.' })
    expect(parseOrderSummary('Hola, soy Teca')).toBeNull()
  })
})

const msg = (id: number, body = 'x'): ChatMessage => ({ id, role: 'customer', body, createdAt: '2026-10-17T10:00:00Z' })

describe('token de chat', () => {
  it('genera tokens válidos para la API y distintos entre sí', () => {
    const a = createChatToken()
    expect(chatToken.safeParse(a).success).toBe(true)
    expect(createChatToken()).not.toBe(a)
  })

  it('reutiliza el guardado y tolera un almacenamiento bloqueado', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    const first = loadChatToken(storage)
    expect(loadChatToken(storage)).toBe(first)

    const blocked = {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => {
        throw new Error('bloqueado')
      },
    }
    expect(chatToken.safeParse(loadChatToken(blocked)).success).toBe(true)
    expect(chatToken.safeParse(loadChatToken(null)).success).toBe(true)
  });

  it('descarta un token guardado que no es válido', () => {
    const storage = { getItem: () => 'corto', setItem: () => {} }
    expect(loadChatToken(storage)).not.toBe('corto')
  })
})

describe('mensajes', () => {
  it('une sin duplicar y en orden', () => {
    const merged = mergeMessages([msg(1), msg(3)], [msg(2), msg(3, 'nuevo')])
    expect(merged.map((m) => m.id)).toEqual([1, 2, 3])
    expect(merged[2]?.body).toBe('nuevo')
  })

  it('calcula el último id', () => {
    expect(lastMessageId([])).toBe(0)
    expect(lastMessageId([msg(4), msg(9), msg(2)])).toBe(9)
  })

  it('avisa que quedó anotado para el equipo sin prometer que una persona escriba en el chat', () => {
    expect(statusNotice('open')).toBeNull()
    expect(statusNotice('needs_human')).toMatch(/anotada para el equipo/)
    expect(statusNotice('needs_human')).toMatch(/asistente sigue/)
    expect(statusNotice('with_human')).toBe(statusNotice('needs_human'))
  })
})

describe('startsNewConversation', () => {
  const teca = (body: string) => ({ role: 'assistant' as const, body })
  const cancelled = teca('Listo, cancelé el pedido. No dudes en volver a escribirnos.')

  it('tras cancelar, «Hola» o un botón abren una conversación nueva', () => {
    expect(startsNewConversation(cancelled, 'Hola', false)).toBe(true)
    expect(startsNewConversation(cancelled, '¡Holaaa! buenas tardes', false)).toBe(true)
    expect(startsNewConversation(cancelled, 'Ver los productos', true)).toBe(true)
  })

  it('tras cancelar, otro texto cualquiera sigue en la misma conversación', () => {
    expect(startsNewConversation(cancelled, 'gracias', false)).toBe(false)
    expect(startsNewConversation(cancelled, 'quiero hacer un pedido', false)).toBe(false)
  })

  it('también cuando se registró una cotización o se confirmó el pago', () => {
    expect(startsNewConversation(teca('Listo, registré tu pedido COT-000012. El equipo lo revisa.'), 'Hola', false)).toBe(true)
    expect(startsNewConversation(teca('¡Listo, recibimos tu pago de S/ 297.00! Tu pedido PED-000009 ya está en producción.'), 'Pedido para mi empresa', true)).toBe(true)
  })

  it('un pedido que espera su pago NO termina la conversación: la captura se sube en ella', () => {
    const waiting = teca('Listo, tu pedido PED-000009 quedó registrado por S/ 297.00.\n\nPara empezar a producir… toca «Subir captura de pago»')
    expect(startsNewConversation(waiting, 'Hola', false)).toBe(false)
    expect(startsNewConversation(waiting, 'Ver los productos', true)).toBe(false)
  })

  it('en plena conversación, ni «Hola» ni un botón la reinician', () => {
    expect(startsNewConversation(teca('¿Cuántas unidades quieres?'), 'Hola', false)).toBe(false)
    expect(startsNewConversation({ role: 'customer', body: 'Hola' }, 'Hola', false)).toBe(false)
    expect(startsNewConversation(undefined, 'Hola', false)).toBe(false)
  })
})

describe('splitFlowFooter', () => {
  const footer = '(Pedido paso a paso · escribe «cancelar» para salir)'

  it('quita la frase final del pedido paso a paso y avisa que la tenía', () => {
    expect(splitFlowFooter(`¿Cuántas unidades quieres?\n${footer}`)).toEqual({ text: '¿Cuántas unidades quieres?', inFlow: true })
    expect(splitFlowFooter(`Este es tu pedido:\n• 1 × Moshaco — S/ 433.90\n\n¿Confirmas el pedido? (sí/no)\n${footer}\n`)).toMatchObject({ inFlow: true })
  })

  it('un mensaje normal queda igual', () => {
    expect(splitFlowFooter('Hola, ¿qué te interesa?')).toEqual({ text: 'Hola, ¿qué te interesa?', inFlow: false })
    expect(splitFlowFooter('Para salir escribe «cancelar» cuando quieras.').inFlow).toBe(false)
  })
})

describe('parseBody', () => {
  it('convierte la lista de precios en tarjetas sin tocar las cifras', () => {
    const blocks = parseBody('Estos son:\n• Moshaco: desde S/ 197.00\n• Ñañito: desde S/ 178.00\nEl precio baja.')
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'price', 'price', 'text'])
    expect(blocks[1]).toEqual({ kind: 'price', name: 'Moshaco', price: 'S/ 197.00' })
  })

  it('destaca el total y absorbe su nota', () => {
    const blocks = parseBody('• 2 × Moshaco — S/ 394.00\nTotal estimado: S/ 394.00\nSe registra como pedido.')
    expect(blocks.map((b) => b.kind)).toEqual(['line', 'total'])
    expect(blocks[1]).toEqual({ kind: 'total', amount: 'S/ 394.00', note: 'Se registra como pedido.' })
  })

  it('el resumen del pedido con grabado, sin precio o con «Total a pagar» no se confunde con la tarjeta de un modelo', () => {
    const blocks = parseBody('Este es tu pedido:\n• 1 × Sacha Paleta · Con mango · 52*30*2 — S/ 335.90 (grabado: «Familia Rojas»)\n• 2 × Moshaco · Small · 35*25*2 — precio por confirmar\nTotal a pagar: S/ 335.90\nLo registro como pedido.\nA nombre de: Ana')
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'line', 'line', 'total', 'text'])
    expect(blocks[1]).toEqual({ kind: 'line', label: '1 × Sacha Paleta · Con mango · 52*30*2 (grabado: «Familia Rojas»)', amount: 'S/ 335.90' })
    expect(blocks[3]).toEqual({ kind: 'total', amount: 'S/ 335.90', note: 'Lo registro como pedido.', label: 'Total a pagar' })
  })

  it('deja intacto un texto sin formato especial', () => {
    expect(parseBody('Hola')).toEqual([{ kind: 'text', text: 'Hola' }])
  })
})

describe('photoForModel', () => {
  it('encuentra la foto sin importar tildes ni mayúsculas', () => {
    expect(photoForModel('Ñañito')?.src).toBe('/images/experience/nanito.webp')
    expect(photoForModel('bosques amazonicos')?.src).toBe('/images/experience/bosques-amazonicos.webp')
  })

  it('devuelve undefined si el modelo no tiene foto', () => {
    expect(photoForModel('2 × Moshaco')).toBeUndefined()
  })
})

describe('messageTime y typedLength', () => {
  it('no devuelve hora si la fecha falta', () => {
    expect(messageTime('')).toBe('')
    expect(messageTime('no-es-fecha')).toBe('')
  })

  it('la escritura avanza y siempre termina a tiempo', () => {
    expect(typedLength(100, 0)).toBe(0)
    expect(typedLength(100, 700)).toBe(50)
    expect(typedLength(100, 5000)).toBe(100)
    expect(typedLength(0, 0)).toBe(0)
  })
})

describe('parseBody · productos', () => {
  it('reconoce cada modelo con colección, medidas y frase, sin confundirlo con una línea de pedido', () => {
    const body = 'Estos son:\n• Moshaco (Colección Parrilla) — Large 65*46*4 · Small 35*25*2\n  La joya de la corona.\n• Ya Vuelta — Circular 40*1.5\n• 2 × Moshaco — S/ 394.00'
    const blocks = parseBody(body)
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'product', 'product', 'line'])
    expect(blocks[1]).toEqual({ kind: 'product', name: 'Moshaco', collection: 'Colección Parrilla', sizes: 'Large 65*46*4 · Small 35*25*2', description: 'La joya de la corona.' })
    expect(blocks[2]).toEqual({ kind: 'product', name: 'Ya Vuelta', collection: null, sizes: 'Circular 40*1.5', description: null })
  })
})

describe('formatSizes', () => {
  it('escribe las medidas con × y cm', () => {
    expect(formatSizes('Large 65*46*4 · Small 35*25*2')).toBe('Large 65 × 46 × 4 cm · Small 35 × 25 × 2 cm')
    expect(formatSizes('Circular 40*1.5')).toBe('Circular 40 × 1.5 cm')
  })

  it('deja igual lo que no es una medida', () => {
    expect(formatSizes('medidas por confirmar')).toBe('medidas por confirmar')
  })
})

describe('mensajes que no se guardan (agresión verbal)', () => {
  const entry = (id: number, role: 'customer' | 'assistant', body = 'x') => ({ id, role, body, createdAt: '' })

  it('no cuentan para pedir los mensajes nuevos al servidor', () => {
    expect(lastMessageId([entry(4, 'assistant'), entry(4.001, 'customer'), entry(4.002, 'assistant')])).toBe(4)
  })

  it('se muestran al final de lo guardado, en orden y sin chocar entre sí', () => {
    const saved = [entry(1, 'assistant'), entry(2, 'customer'), entry(3, 'assistant')]
    const first = transientMessages(saved, 'Pene', 'Disculpa')
    const second = transientMessages([...saved, ...first], 'Basura', 'Noto un tono agresivo')
    const merged = mergeMessages([...saved, ...first], second)
    expect(merged.map((m) => m.body)).toEqual(['x', 'x', 'x', 'Pene', 'Disculpa', 'Basura', 'Noto un tono agresivo'])
    expect(new Set(merged.map((m) => m.id)).size).toBe(merged.length)
    expect(merged.at(-1)!.id).toBeLessThan(4)
  })

  it('cuenta los mensajes agresivos seguidos; uno respetuoso reinicia la cuenta', () => {
    const saved = [entry(1, 'assistant'), entry(1.001, 'customer'), entry(1.002, 'assistant'), entry(1.003, 'customer'), entry(1.004, 'assistant')]
    expect(trailingWarnings(saved)).toBe(2)
    expect(trailingWarnings([...saved, entry(2, 'customer'), entry(3, 'assistant')])).toBe(0)
    expect(trailingWarnings([entry(1, 'assistant')])).toBe(0)
  })
})

describe('chatImage', () => {
  it('pide la imagen con el token en un encabezado y devuelve el archivo', async () => {
    const calls: [string, RequestInit | undefined][] = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      calls.push([url, init])
      return new Response(new Blob(['x'], { type: 'image/png' }))
    }) as unknown as typeof fetch
    const blob = await chatImage(7, 'tok-123', fetcher)
    expect(blob.type).toBe('image/png')
    expect(calls[0]![0]).toBe('/api/chat/attachments/7')
    expect(calls[0]![0]).not.toContain('tok-123')
    expect(calls[0]![1]?.headers).toEqual({ 'x-chat-token': 'tok-123' })
  })

  it('si no existe, falla', async () => {
    await expect(chatImage(7, 'tok', (async () => new Response('x', { status: 404 })) as unknown as typeof fetch)).rejects.toThrow()
  })
})

describe('parseRich', () => {
  it('separa párrafos y arma listas con viñetas', () => {
    const blocks = parseRich('Ya casi. Necesito estos datos:\n\n• Tu celular\n• Tu correo\n\nEnvíamelos en un solo mensaje.\n\nEjemplo:\n987654321, ana@correo.com')
    expect(blocks).toEqual([
      { kind: 'p', lines: [{ label: null, text: 'Ya casi. Necesito estos datos:' }] },
      { kind: 'ul', items: ['Tu celular', 'Tu correo'] },
      { kind: 'p', lines: [{ label: null, text: 'Envíamelos en un solo mensaje.' }] },
      { kind: 'p', lines: [{ label: 'Ejemplo', text: '' }, { label: null, text: '987654321, ana@correo.com' }] },
    ])
  })

  it('reconoce listas numeradas y rótulos con su valor', () => {
    const blocks = parseRich('Estos son nuestros modelos:\n\n1. Moshaco\n2. Sacha Paleta\n\nA nombre de: Ana · ana@correo.com\nEntrega en: Jr. Lima 123, Tarapoto')
    expect(blocks[1]).toEqual({ kind: 'ol', items: [{ n: '1', text: 'Moshaco' }, { n: '2', text: 'Sacha Paleta' }] })
    expect(blocks[2]).toEqual({
      kind: 'p',
      lines: [{ label: 'A nombre de', text: 'Ana · ana@correo.com' }, { label: 'Entrega en', text: 'Jr. Lima 123, Tarapoto' }],
    })
  })

  it('una frase corrida es texto simple y lo demás no', () => {
    expect(isPlainText(parseRich('¡Hola! ¿Qué te interesa?'))).toBe(true)
    expect(isPlainText(parseRich('Hola.\n\nSegundo párrafo.'))).toBe(false)
    expect(isPlainText(parseRich('Me falta tu correo.\nEjemplo: a@b.co'))).toBe(false)
  })
})

describe('flowChips', () => {
  it('el modelo se elige con un botón que envía su número', () => {
    const body = 'Estos son nuestros modelos:\n\n1. Moshaco · Large · 65*46*4 — S/ 197.00\n2. Ya Vuelta · Circular · 40*1.5 — S/ 99.00\n\n¿Cuál quieres? Responde con el número o el nombre.'
    expect(flowChips(body)).toEqual([
      { label: 'Moshaco · Large · 65*46*4', value: '1' },
      { label: 'Ya Vuelta · Circular · 40*1.5', value: '2' },
    ])
  })

  it('la cantidad y el grabado tienen respuestas de un toque', () => {
    expect(flowChips('¿Cuántas unidades quieres de Moshaco?')).toEqual(['1', '2', '3', '4', '5'])
    expect(flowChips('¿Quieres grabado en esta tabla?')).toEqual([{ label: 'Sin grabado', value: 'no' }])
  })

  it('la vista previa del grabado tiene el botón para continuar', () => {
    expect(flowChips('Así quedaría «Ana» en la esquina. Toca «Quiero esta posición» o escribe «continuar» para dejarla ahí.')).toEqual([{ label: 'Continuar', value: 'continuar' }])
  })

  it('las preguntas de texto libre no tienen botones', () => {
    expect(flowChips('Ya casi. Para registrar tu pedido necesito estos datos:')).toBeNull()
    expect(flowChips('Hola')).toBeNull()
  })
})

describe('tarjeta del pedido', () => {
  const body = 'Estos son nuestros modelos:\n\n1. Moshaco · XL · 65*46*4 — S/ 100.00\n2. Ya Vuelta · Mediana — precio por confirmar\n\n¿Cuál quieres? Responde con el número o el nombre.\nSi buscas otra medida o un diseño propio, escríbelo.\n(Pedido paso a paso · escribe «cancelar» para salir)'

  it('saca los modelos de la pregunta del pedido', () => {
    expect(parseProductRows(body)).toEqual([
      { n: 1, product: 'Moshaco', variant: 'XL', dimensions: '65*46*4', price: 'S/ 100.00' },
      { n: 2, product: 'Ya Vuelta', variant: 'Mediana', dimensions: null, price: 'precio por confirmar' },
    ])
    expect(parseProductRows('Hola, ¿en qué te ayudo?')).toBeNull()
  })

  it('quita la lista del mensaje (la reemplaza la tarjeta) pero deja la frase final y el pie del pedido', () => {
    const shown = withoutProductRows(body)
    expect(shown).not.toMatch(/Moshaco|Responde con el número/)
    expect(shown).toContain('Elige tu modelo, la cantidad y si quieres grabado')
    expect(shown).toContain('otra medida o un diseño propio')
    expect(shown).toContain('Pedido paso a paso')
  })

  it('ofrece de 1 a 20 y de 5 en 5 hasta el tope', () => {
    const options = quantityOptions(100)
    expect(options.slice(0, 3)).toEqual([1, 2, 3])
    expect(options).toContain(20)
    expect(options).not.toContain(22)
    expect(options.at(-1)).toBe(100)
    expect(quantityOptions(8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('arma un solo mensaje con modelo, cantidad y grabado', () => {
    const row = { product: 'Moshaco', variant: 'XL' }
    expect(orderCardMessage(row, 2, null)).toBe('Quiero 2 unidades de Moshaco XL. Sin grabado.')
    expect(orderCardMessage(row, 1, 'La vida es dura')).toBe('Quiero 1 unidad de Moshaco XL. Grabado: «La vida es dura»')
    expect(orderCardMessage(row, 3, '  «Ana»\n y "Luis" ')).toBe('Quiero 3 unidades de Moshaco XL. Grabado: «Ana y Luis»')
  })
})

describe('predictChips', () => {
  const said = (...texts: string[]) => texts.map((body) => ({ role: 'customer' as const, body }))
  const values = (chips: ReturnType<typeof predictChips>) => chips.map((c) => (typeof c === 'string' ? c : c.value))

  it('al empezar ofrece los atajos de siempre, sin «Agendar cita»', () => {
    const v = values(predictChips([]))
    expect(v[0]).toBe('__ir:catalogo__')
    expect(v).not.toContain('__agendar_cita__')
  })

  it('si el cliente quiere comprar, hacer el pedido pasa a ser el botón principal', () => {
    expect(predictChips(said('Me interesa una tabla'))[0]).toMatchObject({ value: 'Quiero hacer un pedido', primary: true })
  })

  it('con varias señales de interés seguidas también se anticipa el pedido', () => {
    expect(predictChips(said('cuanto cuesta', 'y el plazo de entrega'))[0]).toMatchObject({ value: 'Quiero hacer un pedido', primary: true })
  })

  it('un tema concreto sube su botón: empresa o grabado', () => {
    expect(values(predictChips(said('somos una empresa')))).toContain('Pedido para mi empresa')
    expect(values(predictChips(said('hola, mi logo')))[0]).toBe('__ir:grabado__')
  })

  it('no repite lo que el cliente ya preguntó, salvo el catálogo', () => {
    const v = values(predictChips(said('quiero hacer un pedido')))
    expect(v).not.toContain('Quiero hacer un pedido')
    expect(v).toContain('__ir:catalogo__')
  })

  it('lo que se ve mejor en la web trae un botón que lleva a esa parte de la página', () => {
    expect(values(predictChips(said('quiero poner mi logo')))).toContain('__ir:grabado__')
    expect(values(predictChips(said('somos una empresa')))).toContain('__ir:empresa__')
    expect(values(predictChips(said('que modelos tienen')))).toContain('__ir:catalogo__')
  })

  it('sin tildes ni mayúsculas igual reconoce la intención de compra', () => {
    expect(predictChips(said('QUISIERA COTIZACIÓN'))[0]).toMatchObject({ value: 'Quiero hacer un pedido' })
  })
})

describe('opciones numeradas', () => {
  const body = '¡Con gusto te ayudo! ¿Para qué la quieres?\n1. Para mi casa\n2. Para mi trabajo\n3. **Para mi empresa**.\nMarca el número.'

  it('reconoce las opciones seguidas desde el 1', () => {
    expect(numberedOptions(body)).toEqual([
      { n: '1', text: 'Para mi casa' },
      { n: '2', text: 'Para mi trabajo' },
      { n: '3', text: 'Para mi empresa' },
    ])
  })

  it('no inventa opciones con una sola línea o si no empiezan en 1', () => {
    expect(numberedOptions('1. Solo una')).toEqual([])
    expect(numberedOptions('2. Dos\n3. Tres')).toEqual([])
  })

  it('arma botones con el número y envía el texto', () => {
    expect(optionChips(numberedOptions(body))[1]).toEqual({ label: '2 · Para mi trabajo', value: 'Para mi trabajo' })
  })

  it('cambia el número escrito por el texto de la opción', () => {
    const options = numberedOptions(body)
    expect(resolveNumberReply('3', options)).toBe('Para mi empresa')
    expect(resolveNumberReply(' 1. ', options)).toBe('Para mi casa')
    expect(resolveNumberReply('4', options)).toBe('4')
    expect(resolveNumberReply('quiero dos', options)).toBe('quiero dos')
  })

  it('nombrar casa, trabajo o empresa equivale a tocar esa opción', () => {
    const options = numberedOptions(body)
    expect(resolveNumberReply('Quiero para mi casa una tabla', options)).toBe('Para mi casa')
    expect(resolveNumberReply('es para el TRABAJO', options)).toBe('Para mi trabajo')
    expect(resolveNumberReply('para mi empresa', options)).toBe('Para mi empresa')
    expect(resolveNumberReply('casamiento', options)).toBe('casamiento')
    expect(resolveNumberReply('para mi casa', [])).toBe('para mi casa')
  })
})

describe('parsePaymentRequest', () => {
  it('lee el pedido de pago por Yape/Plin, aunque venga después del aviso del pedido', () => {
    const body = `Listo, tu pedido PED-000123 quedó registrado por S/ 341.00.\n\n${paymentRequestText('PED-000123', 341)}`
    const pay = parsePaymentRequest(body)
    expect(pay?.method).toBe('yape_plin')
    expect(pay?.code).toBe('PED-000123')
    expect(pay?.rows[0]).toEqual({ label: 'Monto', value: 'S/ 341.00' })
    expect(pay?.rows.map((r) => r.label)).toEqual(['Monto', 'Número', 'Mensaje del pago'])
    expect(pay?.note).toContain('el equipo verifica el pago')
  })

  it('lee el pedido de pago por depósito con sus cuentas', () => {
    const pay = parsePaymentRequest(depositRequestText('PED-000124', 170)!)
    expect(pay?.method).toBe('deposit')
    expect(pay?.rows.at(-1)).toEqual({ label: 'Concepto o referencia', value: 'PED-000124' })
  })

  it('no toma otros mensajes', () => {
    expect(parsePaymentRequest('¿Cómo quieres pagar?\n\n• Yape / Plin\n• Depósito')).toBeNull()
    expect(parsePaymentRequest('Toca «Subir captura de pago» cuando quieras.')).toBeNull()
  })
})

describe('formulario de datos del pedido', () => {
  const ask = [
    'Ya casi. Para registrar tu pedido necesito estos datos:',
    '',
    '• Tu nombre completo',
    '• Tu celular',
    '• Tu correo',
    '• Tu dirección de entrega (calle, número, distrito y ciudad)',
    '',
    'Envíamelos en un solo mensaje.',
    '',
    'Ejemplo:',
    'Ana Pérez, 987654321, ana@correo.com, Jr. Lima 123, Tarapoto',
    '(Pedido paso a paso · escribe «cancelar» para salir)',
  ].join('\n')
  const values = { name: ' Brigitte  Giraud ', phone: '948 467 431', email: 'brigitte@correo.com', address: 'Av. General Córdova 431,\nMiraflores' }

  it('reconoce el pedido de datos y si falta el nombre', () => {
    expect(parseDataRequest(ask)).toEqual({ withName: true })
    expect(parseDataRequest(ask.replace('• Tu nombre completo\n', ''))).toEqual({ withName: false })
    expect(parseDataRequest('¿Confirmas el pedido?')).toBeNull()
  })

  it('quita las instrucciones de escribir todo en un mensaje y conserva el pie del pedido', () => {
    const shown = withoutDataInstructions(ask)
    expect(shown).toBe('Último paso: tus datos.\n(Pedido paso a paso · escribe «cancelar» para salir)')
    expect(shown).not.toContain('Envíamelos')
    expect(shown).toContain('(Pedido paso a paso')
  })

  it('marca cada casilla mal llenada y deja pasar el formulario completo', () => {
    expect(Object.keys(checkCustomerForm({ name: '', phone: '12', email: 'x', address: 'Lima' }, true)).sort()).toEqual(['address', 'email', 'name', 'phone'])
    expect(checkCustomerForm({ ...values, name: '' }, false)).toEqual({})
    expect(checkCustomerForm(values, true)).toEqual({})
  })

  it('el celular tiene 9 dígitos y el correo, una terminación conocida', () => {
    const errors = (patch: Partial<typeof values>) => Object.keys(checkCustomerForm({ ...values, ...patch }, true))
    expect(errors({ phone: '98564231455' })).toEqual(['phone'])
    expect(errors({ phone: '98765432' })).toEqual(['phone'])
    expect(errors({ phone: '+51 987 654 321' })).toEqual([])
    expect(errors({ email: 'pedro@gmail.comkksl' })).toEqual(['email'])
    expect(errors({ email: 'pedro@gmail' })).toEqual(['email'])
    expect(errors({ email: 'ana@outlook.com' })).toEqual([])
    expect(errors({ email: 'ventas@empresa.com.pe' })).toEqual([])
  })

  it('lee lo que envió el formulario para mostrarlo en su tarjeta', () => {
    expect(parseFormMessage(customerFormMessage(values, false))).toEqual([
      { label: 'Celular', value: '948467431' },
      { label: 'Correo', value: 'brigitte@correo.com' },
      { label: 'Dirección', value: 'Av. General Córdova 431, Miraflores' },
    ])
    expect(parseFormMessage('Celular: 948467431\nQuiero cambiar algo')).toBeNull()
  })

  it('envía un dato por línea, con su etiqueta, y sin nombre si ya se dio', () => {
    expect(customerFormMessage(values, true)).toBe('Nombre: Brigitte Giraud\nCelular: 948467431\nCorreo: brigitte@correo.com\nDirección: Av. General Córdova 431, Miraflores')
    expect(customerFormMessage(values, false)).not.toContain('Nombre:')
  })
})

describe('retomar un pedido a medias al volver a la página', () => {
  const store = () => {
    const data = new Map<string, string>()
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
  }
  const msg = (role: 'assistant' | 'customer', body: string) => ({ id: 1, role, body, createdAt: '' })
  const TOKEN = 'x'.repeat(32)

  it('solo se retoma un pedido paso a paso (el pago ya no espera captura)', () => {
    expect(isResumable(msg('assistant', paymentRequestText('PED-000123', 341)!))).toBe(false)
    expect(isResumable(msg('assistant', '¿Cuántas unidades?\n(Pedido paso a paso · escribe «cancelar» para salir)'))).toBe(true)
    expect(isResumable(msg('assistant', 'Hola, soy Teca.'))).toBe(false)
    expect(isResumable(msg('customer', 'cancelar'))).toBe(false)
    expect(isResumable(undefined)).toBe(false)
  })

  it('guarda el token, lo devuelve dentro de 2 días y lo olvida al terminar', () => {
    const s = store()
    rememberResumable(TOKEN, s, 1000)
    expect(loadResumable(s, 1000 + 86_400_000)).toBe(TOKEN)
    expect(loadResumable(s, 1000 + 2 * 86_400_000)).toBeNull()
    rememberResumable(null, s)
    expect(loadResumable(s, 1000)).toBeNull()
  })

  it('ignora datos dañados o un almacenamiento bloqueado', () => {
    const s = store()
    s.setItem('woodland-chat-pedido', '{roto')
    expect(loadResumable(s)).toBeNull()
    s.setItem('woodland-chat-pedido', JSON.stringify({ token: 'corto', at: Date.now() }))
    expect(loadResumable(s)).toBeNull()
    expect(loadResumable(null)).toBeNull()
    expect(() => rememberResumable(TOKEN, null)).not.toThrow()
  })
})
