// ============================================================
// Google Calendar — cria/atualiza/cancela eventos
// Usa service account; cada clínica compartilha o calendário com a SA
// ============================================================

import { google } from 'googleapis';
import { logger } from './logger.js';

let calendar = null;

function client() {
  if (calendar) return calendar;
  const auth = new google.auth.GoogleAuth({
    keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH,
    scopes: ['https://www.googleapis.com/auth/calendar'],
  });
  calendar = google.calendar({ version: 'v3', auth });
  return calendar;
}

export async function criarEvento({
  calendar_id, titulo, descricao, inicio, fim, atendees = [], timezone = 'America/Sao_Paulo',
}) {
  try {
    const { data } = await client().events.insert({
      calendarId: calendar_id,
      requestBody: {
        summary: titulo,
        description: descricao,
        start: { dateTime: inicio, timeZone: timezone },
        end:   { dateTime: fim, timeZone: timezone },
        attendees,
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 60 * 24 },
            { method: 'popup', minutes: 60 },
          ],
        },
      },
    });
    logger.info({ msg: 'gcal_evento_criado', event_id: data.id, calendar_id });
    return data;
  } catch (err) {
    logger.error({ msg: 'gcal_erro_criar', erro: err.message });
    throw err;
  }
}

export async function listarHorariosLivres({ calendar_id, inicio, fim, duracao_min, horario_funcionamento }) {
  // Busca eventos já marcados
  const { data } = await client().events.list({
    calendarId: calendar_id,
    timeMin: inicio,
    timeMax: fim,
    singleEvents: true,
    orderBy: 'startTime',
  });

  const ocupados = (data.items || []).map(e => ({
    inicio: new Date(e.start.dateTime || e.start.date),
    fim:    new Date(e.end.dateTime || e.end.date),
  }));

  // Gera slots candidatos respeitando horário de funcionamento (ex: 9h-19h)
  const slots = [];
  const ini = new Date(inicio);
  const f = new Date(fim);
  while (ini < f) {
    const fimSlot = new Date(ini.getTime() + duracao_min * 60_000);
    const conflita = ocupados.some(o => ini < o.fim && fimSlot > o.inicio);
    const hora = ini.getHours();
    const dentro = horario_funcionamento
      ? hora >= horario_funcionamento.abre && hora < horario_funcionamento.fecha
      : (hora >= 9 && hora < 19);
    if (!conflita && dentro) slots.push(new Date(ini));
    ini.setMinutes(ini.getMinutes() + 30);
  }
  return slots.slice(0, 10);
}

export async function cancelarEvento({ calendar_id, event_id }) {
  await client().events.delete({ calendarId: calendar_id, eventId: event_id });
  logger.info({ msg: 'gcal_evento_cancelado', event_id });
}

export async function atualizarEvento({ calendar_id, event_id, updates }) {
  const { data } = await client().events.patch({
    calendarId: calendar_id, eventId: event_id, requestBody: updates,
  });
  return data;
}
