import { GoogleGenerativeAI } from '@google/generative-ai';
import { CSV_TOOL_DECLARATIONS, JSON_TOOL_DECLARATIONS } from './csvTools';

const genAI = new GoogleGenerativeAI(process.env.REACT_APP_GEMINI_API_KEY || '');

const MODEL = 'gemini-2.5-flash';
const IMAGE_MODEL = 'gemini-2.0-flash-exp';

const SEARCH_TOOL = { googleSearch: {} };
const CODE_EXEC_TOOL = { codeExecution: {} };

export const CODE_KEYWORDS = /\b(plot|chart|graph|analyz|statistic|regression|correlat|histogram|visualiz|calculat|compute|run code|write code|execute|pandas|numpy|matplotlib|csv|data)\b/i;

let cachedPrompt = null;

async function loadSystemPrompt() {
  if (cachedPrompt) return cachedPrompt;
  try {
    const res = await fetch('/prompt_chat.txt');
    cachedPrompt = res.ok ? (await res.text()).trim() : '';
  } catch {
    cachedPrompt = '';
  }
  return cachedPrompt;
}

// Yields:
//   { type: 'text', text }           — streaming text chunks
//   { type: 'fullResponse', parts }  — when code was executed; replaces streamed text
//   { type: 'grounding', data }      — Google Search metadata
//
// fullResponse parts: { type: 'text'|'code'|'result'|'image', ... }
//
// useCodeExecution: pass true to use codeExecution tool (CSV/analysis),
//                   false (default) to use googleSearch tool.
// Note: Gemini does not support both tools simultaneously.
export const streamChat = async function* (history, newMessage, imageParts = [], useCodeExecution = false) {
  const systemInstruction = await loadSystemPrompt();
  const tools = useCodeExecution ? [CODE_EXEC_TOOL] : [SEARCH_TOOL];
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools,
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = systemInstruction
    ? [
        {
          role: 'user',
          parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
        },
        { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
        ...baseHistory,
      ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  const parts = [
    { text: newMessage },
    ...imageParts.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
    })),
  ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

  const result = await chat.sendMessageStream(parts);

  // Stream text chunks for live display
  for await (const chunk of result.stream) {
    const chunkParts = chunk.candidates?.[0]?.content?.parts || [];
    for (const part of chunkParts) {
      if (part.text) yield { type: 'text', text: part.text };
    }
  }

  // After stream: inspect all response parts
  const response = await result.response;
  const allParts = response.candidates?.[0]?.content?.parts || [];

  const hasCodeExecution = allParts.some(
    (p) =>
      p.executableCode ||
      p.codeExecutionResult ||
      (p.inlineData && p.inlineData.mimeType?.startsWith('image/'))
  );

  if (hasCodeExecution) {
    // Build ordered structured parts to replace the streamed text
    const structuredParts = allParts
      .map((p) => {
        if (p.text) return { type: 'text', text: p.text };
        if (p.executableCode)
          return {
            type: 'code',
            language: p.executableCode.language || 'PYTHON',
            code: p.executableCode.code,
          };
        if (p.codeExecutionResult)
          return {
            type: 'result',
            outcome: p.codeExecutionResult.outcome,
            output: p.codeExecutionResult.output,
          };
        if (p.inlineData)
          return { type: 'image', mimeType: p.inlineData.mimeType, data: p.inlineData.data };
        return null;
      })
      .filter(Boolean);

    yield { type: 'fullResponse', parts: structuredParts };
  }

  // Grounding metadata (search sources)
  const grounding = response.candidates?.[0]?.groundingMetadata;
  if (grounding) {
    console.log('[Search grounding]', grounding);
    yield { type: 'grounding', data: grounding };
  }
};

// ── Function-calling chat for CSV tools ───────────────────────────────────────
// Gemini picks a tool + args → executeFn runs it client-side (free) → Gemini
// receives the result and returns a natural-language answer.
//
// executeFn(toolName, args) → plain JS object with the result
// Returns the final text response from the model.

export const chatWithCsvTools = async (history, newMessage, csvHeaders, executeFn) => {
  const systemInstruction = await loadSystemPrompt();
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ functionDeclarations: CSV_TOOL_DECLARATIONS }],
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = systemInstruction
    ? [
        {
          role: 'user',
          parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
        },
        { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
        ...baseHistory,
      ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  // Include column names so the model can match user intent to exact column names
  const msgWithContext = csvHeaders?.length
    ? `[CSV columns: ${csvHeaders.join(', ')}]\n\n${newMessage}`
    : newMessage;

  let response = (await chat.sendMessage(msgWithContext)).response;

  // Accumulate chart payloads and a log of every tool call made
  const charts = [];
  const toolCalls = [];

  // Function-calling loop (Gemini may chain multiple tool calls)
  for (let round = 0; round < 5; round++) {
    const parts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = parts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[CSV Tool]', name, args);
    const toolResult = executeFn(name, args);
    console.log('[CSV Tool result]', toolResult);

    // Log the call for persistence
    toolCalls.push({ name, args, result: toolResult });

    // Capture chart payloads so the UI can render them
    if (toolResult?._chartType) {
      charts.push(toolResult);
    }

    response = (
      await chat.sendMessage([
        { functionResponse: { name, response: { result: toolResult } } },
      ])
    ).response;
  }

  return { text: response.text(), charts, toolCalls };
};

// ── Generate image using Gemini ─────────────────────────────────────────────────

const generateImageFromPrompt = async (prompt, anchorImages = []) => {
  try {
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash-exp-image-generation',
      generationConfig: {
        responseModalities: ['Text', 'Image'],
      },
    });

    const parts = [{ text: `Generate an image: ${prompt}` }];
    
    if (anchorImages.length > 0) {
      anchorImages.forEach(img => {
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/png',
            data: img.data,
          },
        });
      });
      parts[0].text = `Using the attached image(s) as reference/inspiration, generate an image: ${prompt}`;
    }

    const result = await model.generateContent(parts);
    const response = await result.response;
    const responseParts = response.candidates?.[0]?.content?.parts || [];
    
    for (const part of responseParts) {
      if (part.inlineData) {
        return {
          data: part.inlineData.data,
          mimeType: part.inlineData.mimeType,
          prompt,
        };
      }
    }
    
    return { error: 'No image was generated. The model may not support this type of image.' };
  } catch (err) {
    console.error('Image generation failed:', err);
    if (err.message?.includes('429') || err.message?.includes('quota')) {
      return { error: 'Image generation quota exceeded. Please try again tomorrow or enable billing on your Google Cloud account.' };
    }
    return { error: 'Image generation failed: ' + err.message };
  }
};

// ── Function-calling chat for JSON tools (YouTube data) ─────────────────────────

export const chatWithJsonTools = async (history, newMessage, imageParts = [], executeFn) => {
  try {
    const systemInstruction = await loadSystemPrompt();
    const model = genAI.getGenerativeModel({
      model: MODEL,
      tools: [{ functionDeclarations: JSON_TOOL_DECLARATIONS }],
    });

    const baseHistory = history.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content || '' }],
    }));

    const chatHistory = systemInstruction
      ? [
          {
            role: 'user',
            parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
          },
          { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
          ...baseHistory,
        ]
      : baseHistory;

    const chat = model.startChat({ history: chatHistory });

    const msgParts = [
      { text: newMessage },
      ...imageParts.map((img) => ({
        inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
      })),
    ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

    console.log('[chatWithJsonTools] Sending message...');
    let response = (await chat.sendMessage(msgParts)).response;
    console.log('[chatWithJsonTools] Got response, checking for function calls...');

    const charts = [];
    const toolCalls = [];
    const videos = [];
    const images = [];

    for (let round = 0; round < 5; round++) {
      const parts = response.candidates?.[0]?.content?.parts || [];
      console.log('[chatWithJsonTools] Response parts:', parts.map(p => Object.keys(p)));
      const funcCall = parts.find((p) => p.functionCall);
      if (!funcCall) {
        console.log('[chatWithJsonTools] No function call found, breaking loop');
        break;
      }

      const { name, args } = funcCall.functionCall;
      console.log('[JSON Tool] Calling:', name, 'with args:', args);
      
      let toolResult;
      try {
        toolResult = executeFn(name, args);
        console.log('[JSON Tool result]', toolResult);
      } catch (execErr) {
        console.error('[JSON Tool] Execution error:', execErr);
        toolResult = { error: execErr.message };
      }

      toolCalls.push({ name, args, result: toolResult });

      if (toolResult?._chartType) {
        charts.push(toolResult);
      }

      if (toolResult?._videoCard) {
        videos.push(toolResult);
      }

      if (toolResult?._generateImage) {
        console.log('[JSON Tool] Generating image with prompt:', toolResult.prompt);
        const generated = await generateImageFromPrompt(toolResult.prompt, imageParts);
        console.log('[JSON Tool] Image generation result:', generated ? 'success' : 'failed', generated?.error);
        if (generated && generated.data && !generated.error) {
          images.push(generated);
          toolResult.generated = true;
          toolResult.success = true;
        } else {
          toolResult.generated = false;
          toolResult.error = generated?.error || 'Image generation failed';
        }
      }

      response = (
        await chat.sendMessage([
          { functionResponse: { name, response: { result: toolResult } } },
        ])
      ).response;
    }

    return { text: response.text(), charts, toolCalls, videos, images };
  } catch (err) {
    console.error('[chatWithJsonTools] Error:', err);
    throw err;
  }
};
