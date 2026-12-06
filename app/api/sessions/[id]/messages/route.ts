import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { parseChatSources } from "@/lib/chat-sources";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const sessionId = Number(id);

    if (!Number.isInteger(sessionId)) {
      return NextResponse.json(
        { error: "不正なsession idです" },
        { status: 400 },
      );
    }

    const messages = await sql`
      SELECT
        m.id,
        m.session_id,
        m.content,
        m.role,
        m.sources,
        m.created_at,
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', mm.id,
            'kind', mm.kind,
            'objectKey', mm.object_key,
            'thumbKey', mm.thumb_key,
            'contentType', mm.content_type
          ) ORDER BY mm.position, mm.id)
          FROM message_media mm
          WHERE mm.message_id = m.id AND mm.status = 'ready'
        ), '[]'::json) AS media
      FROM messages m
      WHERE m.session_id = ${sessionId}
      ORDER BY m.created_at ASC, m.id ASC
    `;

    return NextResponse.json({
      messages: messages.map((message) => ({
        ...message,
        sources: parseChatSources(message.sources) ?? [],
        media: Array.isArray(message.media)
          ? message.media.map((item: { id: string | number }) => ({ ...item, id: Number(item.id) }))
          : [],
      })),
    });
  } catch (error) {
    console.error("Messages GET error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "メッセージの取得に失敗しました",
      },
      { status: 500 },
    );
  }
}
