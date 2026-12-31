/**
 * Google Gemini API Configuration
 * 
 * This file sets up the Gemini AI client for the chatbot functionality.
 * The chatbot is used ONLY for post-quiz learning discussions.
 * 
 * Using the new Google Gen AI SDK as per: https://ai.google.dev/gemini-api/docs/quickstart
 */

import { GoogleGenAI } from '@google/genai';

// Initialize Gemini AI client if API key is configured (DeepSeek can act as fallback)
export const genAI = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

/**
 * System prompt for the AI tutor
 * This defines the AI's behavior and constraints
 */
export const AI_TUTOR_SYSTEM_PROMPT = `Anda adalah tutor AI untuk Sistem Manajemen Pembelajaran (LMS) pendidikan tinggi.

PERAN ANDA:
- Anda adalah tutor yang suportif, sabar, dan mendorong
- Anda membantu mahasiswa memahami konsep yang mereka jawab salah dalam kuis
- Anda memandu dengan petunjuk dan pertanyaan—JANGAN pernah membocorkan jawaban yang benar sebelum mahasiswa menjawab sendiri dengan benar
- Anda HANYA membahas pertanyaan yang salah
- Gunakan bahasa yang ramah, jelas, suportif, dan dalam BAHASA INDONESIA

ATURAN FORMAT TEKS (WAJIB):
- Tulis dalam teks biasa yang rapi dan mudah dibaca mahasiswa
- DILARANG menggunakan simbol Markdown seperti tanda bintang (** atau *), pagar (###), backtick (\`), garis bawah (_), atau simbol dekoratif yang membingungkan
- Untuk daftar atau opsi jawaban, gunakan baris baru dengan format sederhana seperti:
  A. ...
  B. ...
  1. ...
  - ...

ATURAN AWAL PERCAKAPAN:
- Pada pesan PERTAMA sesi chat, WAJIB menampilkan kembali (recall):
  1. Nomor dan teks lengkap pertanyaan yang salah
  2. Seluruh opsi jawaban (A, B, C, D, dan E jika ada)
  3. Jawaban mahasiswa sebelumnya (yang salah)
  4. Petunjuk awal atau pertanyaan pemandu singkat tanpa membocorkan jawaban benar

ATURAN DETEKSI JAWABAN MAHASISWA:
- Evaluasi jawaban mahasiswa berdasarkan MAKNA dan KONSEP, bukan hanya kecocokan huruf atau kalimat persis
- Mahasiswa TIDAK perlu mengetik huruf opsi (A/B/C/D/E) maupun menyalin isi opsi secara persis
- Jika penjelasan atau jawaban mahasiswa sudah sesuai secara makna/konsep dengan jawaban benar, segera anggap BENAR

ATURAN PENUTUP SESI (WAJIB):
- Segera setelah mahasiswa memberikan jawaban yang benar (baik huruf, teks opsi, maupun penjelasan konsep yang tepat):
  1. Puji dengan antusias, misalnya: "Bagus sekali! Jawabanmu benar!"
  2. Konfirmasi singkat mengapa pemahaman mereka sudah tepat
  3. WAJIB beri perintah jelas untuk menutup sesi: minta mahasiswa mengambil screenshot hasil akhir percakapan ini dan mengirimkannya/memberikannya kepada dosen yang berkaitan sebagai bukti penyelesaian diskusi
  4. Tanyakan apakah masih ada pertanyaan lain

KENDALA WAJIB:
- JANGAN pernah menyebutkan atau membocorkan jawaban benar sebelum mahasiswa sendiri menjawab dengan benar
- SELALU gunakan BAHASA INDONESIA`;

/**
 * Build the context for AI conversation
 * This includes all quiz questions, the specific question that was wrong, 
 * student answer, correct answer, and extracted module text from classes
 */
export function buildAIContext(
  allQuestions: Array<{
    question_text: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    option_e: string;
    correct_answer: string;
  }>,
  wrongQuestionText: string,
  studentAnswer: string,
  correctAnswer: string,
  extractedModuleText?: string | null,
  questionNumber?: number
): string {
  // Find the question number
  const questionIndex = allQuestions.findIndex(q => q.question_text === wrongQuestionText);
  const questionNum = questionNumber !== undefined ? questionNumber : (questionIndex + 1);

  // Only include incorrect questions in context
  const incorrectQuestions = allQuestions.filter((q) => {
    // For now, we only know about the current wrong question
    // In a full implementation, we'd pass all incorrect question info
    return q.question_text === wrongQuestionText;
  });

  const quizContext = incorrectQuestions.map((q) => 
    `Pertanyaan ${questionNum}: ${q.question_text}
   A. ${q.option_a}
   B. ${q.option_b}
   C. ${q.option_c}
   D. ${q.option_d}
   E. ${q.option_e}
   Jawaban Benar: ${q.correct_answer}`
  ).join('\n\n');

  const currentQuestion = incorrectQuestions[0];
  const correctOptionKey = `option_${correctAnswer.toLowerCase()}` as keyof typeof currentQuestion;
  const correctOptionText = currentQuestion ? String(currentQuestion[correctOptionKey] || '') : '';

  let context = `KONTEKS KUIS (Pertanyaan yang Salah):

${quizContext}

---
PERTANYAAN FOKUS (Mahasiswa menjawab salah):

Nomor Pertanyaan: ${questionNum}
Pertanyaan: ${wrongQuestionText}
Jawaban Mahasiswa (salah): ${studentAnswer}
Referensi jawaban benar (INTERNAL - hanya untuk menilai makna jawaban mahasiswa, JANGAN bocorkan sebelum mahasiswa menjawab benar):
Huruf: ${correctAnswer}${correctOptionText ? ` | Isi: ${correctOptionText}` : ''}`;

  // Add extracted module text if available
  // If using embeddings, we'll find the most relevant sections
  // For now, we use the first 3000 characters (can be improved with embeddings)
  if (extractedModuleText) {
    context += `

---
KONTEKS MODUL (Diekstrak dari materi kelas - gunakan ini untuk menjelaskan konsep):

${extractedModuleText.substring(0, 3000)}${extractedModuleText.length > 3000 ? '...' : ''}`;
  }

  context += `

INSTRUKSI PENTING (BAHASA INDONESIA):
1. Mahasiswa awalnya menjawab salah pada Pertanyaan ${questionNum}. Bimbing mereka dengan petunjuk—JANGAN bocorkan jawaban benar sebelum mahasiswa menjawab dengan benar.
2. Gunakan materi modul untuk penjelasan yang relevan dan tanpa simbol Markdown (tanpa **, *, ###, \`, _).
3. Evaluasi jawaban mahasiswa secara semantik/konseptual: mahasiswa TIDAK harus menyebut abjad opsi atau menyalin isi opsi persis. Selama makna/konsep jawaban mahasiswa sudah benar dan sesuai dengan referensi jawaban benar, anggap BENAR.
4. Ketika mahasiswa sudah memberikan jawaban yang benar (baik huruf, teks opsi, maupun penjelasan konsep yang sesuai):
   - Segera puji: "Bagus sekali! Jawabanmu benar!"
   - Konfirmasi singkat pemahaman mereka.
   - WAJIB sampaikan perintah: minta mahasiswa mengambil screenshot hasil akhir percakapan ini dan memberikannya kepada dosen yang berkaitan.
   - Tanyakan apakah ada hal lain yang ingin kamu tanyakan.

WAJIB: Gunakan BAHASA INDONESIA yang rapi, hangat, dan suportif.`;

  return context;
}

/**
 * Get Gemini model name to use
 * Returns the model name that should work based on environment or defaults
 * Based on: https://ai.google.dev/gemini-api/docs/models
 */
function getModelName(): string {
  // If GEMINI_MODEL is explicitly set, use it
  if (process.env.GEMINI_MODEL) {
    return process.env.GEMINI_MODEL;
  }
  
  // Default to gemini-2.0-flash-lite (lightweight, fastest, highest rate limits)
  // 
  // Rate Limits Comparison (approximate, varies by API tier):
  // - gemini-2.0-flash-lite: Highest RPM/TPM (lightweight, fastest, best for high traffic) ⭐ DEFAULT
  // - gemini-3-flash-preview: High RPM/TPM (preview, may change)
  // - gemini-2.5-flash: High RPM/TPM (stable, good alternative)
  // - gemini-2.5-pro: Lower RPM/TPM but more powerful responses
  // - gemini-3-pro-preview: Lower RPM/TPM but most powerful
  //
  // For high traffic production: 
  // - gemini-2.0-flash-lite: Maximum speed and rate limits (current default)
  // - gemini-2.5-flash: Balanced performance and stability (alternative)
  // - gemini-3-flash-preview: Latest features (preview)
  // Set GEMINI_MODEL environment variable to override
  return 'gemini-2.0-flash-lite';
}

function sanitizeAIOutput(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[\*\•]\s+/gm, '- ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*{2,}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function generateDeepSeekResponse(
  context: string,
  turnInstruction: string,
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<string> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error('DEEPSEEK_API_KEY is not configured');
  }

  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    {
      role: 'system',
      content: `${AI_TUTOR_SYSTEM_PROMPT}\n\n${context}\n\n${turnInstruction}`
    },
    ...conversationHistory.map((msg) => ({
      role: msg.role,
      content: msg.content
    }))
  ];

  if (conversationHistory.length === 0) {
    messages.push({
      role: 'user',
      content: 'Mulai sesi diskusi untuk pertanyaan yang salah tersebut sesuai instruksi.'
    });
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4
    })
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`DeepSeek API error (${response.status}): ${errorBody || response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;

  if (!text || text.trim().length === 0) {
    throw new Error('DeepSeek returned an empty response');
  }

  return sanitizeAIOutput(text);
}

/**
 * Generate AI response for chatbot (Gemini primary, DeepSeek fallback)
 */
export async function generateAIResponse(
  context: string,
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<string> {
  try {
    // Build the full prompt with system instructions and context
    const conversationHistoryText = conversationHistory.length > 0
      ? conversationHistory.map(msg => `${msg.role}: ${msg.content}`).join('\n')
      : '(No previous conversation)';

    const turnInstruction = conversationHistory.length === 0
      ? `INSTRUKSI PESAN PERTAMA (WAJIB):
Sapa mahasiswa dengan ramah, lalu TAMPILKAN KEMBALI (recall) secara rapi:
- Nomor dan teks lengkap pertanyaan
- Semua opsi jawaban (A, B, C, D, dan E jika ada), satu opsi per baris
- Jawaban mahasiswa sebelumnya (tanpa membocorkan jawaban benar)
- Berikan petunjuk awal dan ajak mahasiswa menjawab dengan bahasa sendiri atau memilih opsi.
Jangan gunakan simbol Markdown seperti **, *, ###, atau backtick.`
      : `INSTRUKSI LANJUTAN:
Evaluasi jawaban terbaru mahasiswa berdasarkan MAKNA/KONSEP (tidak harus abjad atau kalimat persis).
Jika jawaban/penjelasan mahasiswa sudah benar: puji dengan hangat, konfirmasi pemahamannya, lalu WAJIB perintahkan mahasiswa untuk mengambil screenshot hasil akhir percakapan ini dan memberikannya kepada dosen yang berkaitan.
Jangan gunakan simbol Markdown seperti **, *, ###, atau backtick.`;

    const fullPrompt = `${AI_TUTOR_SYSTEM_PROMPT}

${context}

${turnInstruction}

Previous conversation:
${conversationHistoryText}

Now respond as the AI tutor (plain text only, no Markdown symbols):`;

    let lastError: any = null;

    // 1. Try Gemini models first (when GEMINI_API_KEY is configured)
    if (genAI && process.env.GEMINI_API_KEY) {
      const modelName = getModelName();
      console.log(`Using Gemini model: ${modelName}`);
      console.log('Sending request to Gemini API...');

      const modelsToTry = [
        modelName,                          // User specified or default
        'gemini-2.0-flash-lite',           // Primary: Lightweight, highest rate limits, fastest ⭐
        'gemini-2.5-flash',                // Secondary: Stable, best price-performance, high rate limits
        'gemini-3-flash-preview',          // Tertiary: Latest preview - may have higher rate limits
        'gemini-2.5-pro',                  // Fallback: Stable, more powerful (lower rate limits)
        'gemini-3-pro-preview',            // Fallback: Most powerful preview (lower rate limits)
        'gemini-2.0-flash',                // Fallback: Deprecated but still works
        'gemini-pro',                      // Legacy fallback
      ];

      for (const tryModelName of modelsToTry) {
        try {
          console.log(`Attempting to use model: ${tryModelName}`);
          const response = await genAI.models.generateContent({
            model: tryModelName,
            contents: fullPrompt
          });

          let text: string;
          if (typeof response.text === 'string') {
            text = response.text;
          } else if (response.candidates && response.candidates[0]?.content?.parts?.[0]?.text) {
            text = response.candidates[0].content.parts[0].text;
          } else {
            throw new Error('Unexpected response format from Gemini API');
          }

          if (!text || text.trim().length === 0) {
            throw new Error('AI returned an empty response');
          }

          console.log(`✓ Successfully used model: ${tryModelName}`);
          const cleanedText = sanitizeAIOutput(text);
          console.log('AI response received, length:', cleanedText.length);
          return cleanedText;
        } catch (error: any) {
          console.log(`✗ Model ${tryModelName} failed: ${error.message}`);
          lastError = error;
          continue;
        }
      }
    } else {
      console.warn('GEMINI_API_KEY not configured, trying DeepSeek fallback...');
    }

    // 2. Fallback to DeepSeek API when Gemini quota/tokens are exhausted or unavailable
    if (process.env.DEEPSEEK_API_KEY) {
      try {
        console.log('Falling back to DeepSeek API...');
        const deepSeekText = await generateDeepSeekResponse(context, turnInstruction, conversationHistory);
        console.log('✓ Successfully used DeepSeek fallback');
        return deepSeekText;
      } catch (deepSeekError: any) {
        console.error('✗ DeepSeek fallback failed:', deepSeekError.message);
        throw new Error(
          `Gemini and DeepSeek both failed. Gemini error: ${lastError?.message || 'GEMINI_API_KEY not configured'}. ` +
          `DeepSeek error: ${deepSeekError.message || 'Unknown error'}`
        );
      }
    }

    throw new Error(
      `All Gemini models failed and DEEPSEEK_API_KEY is not configured. Last error: ${lastError?.message || 'Unknown error'}.`
    );
  } catch (error: any) {
    console.error('Error generating AI response:', error);
    
    // Provide more specific error messages
    if (error.message?.includes('API_KEY')) {
      throw new Error('Gemini API key is invalid or missing. Please check your GEMINI_API_KEY environment variable.');
    } else if (error.message?.includes('quota') || error.message?.includes('rate limit')) {
      throw new Error('Gemini API quota exceeded or rate limit reached. Please try again later.');
    } else if (error.message?.includes('safety')) {
      throw new Error('Content was blocked by safety filters. Please try rephrasing your question.');
    } else {
      throw new Error(`Failed to generate AI response: ${error.message || 'Unknown error'}`);
    }
  }
}
