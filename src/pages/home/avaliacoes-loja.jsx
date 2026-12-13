import { useEffect, useState } from "react";
import api from "../../services/api.js";
import "./avaliacoes-loja.css";

const estrelasTexto = (n) => "★".repeat(n) + "☆".repeat(5 - n);

// Selo com a nota média + modal de elogios. Uso: <AvaliacoesLoja slug={slug} />
function AvaliacoesLoja({ slug }) {
  const [resumo, setResumo] = useState(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    if (!slug) return undefined;
    let ativo = true;
    setResumo(null);
    setAberto(false);
    api
      .get(`/cardapio_digital/${slug}/avaliacoes`)
      .then(({ data }) => ativo && setResumo(data))
      .catch((err) => console.error("Erro ao consultar avaliações:", err));
    return () => {
      ativo = false;
    };
  }, [slug]);

  if (!resumo?.total) return null;

  const media = Number(resumo.media).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const total = `${resumo.total} ${resumo.total === 1 ? "avaliação" : "avaliações"}`;

  return (
    <>
      <button type="button" className="aval-selo" onClick={() => setAberto(true)}>
        ⭐ {media} <span>({total})</span>
      </button>

      {aberto && (
        <div className="aval-fundo" onClick={() => setAberto(false)}>
          <div
            className="aval-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Avaliações dos clientes"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="aval-topo">
              <div>
                <h3>O que dizem os clientes</h3>
                <small>⭐ {media} · {total}</small>
              </div>
              <button type="button" className="aval-fechar" onClick={() => setAberto(false)} aria-label="Fechar">
                ✕
              </button>
            </div>

            <div className="aval-lista">
              {resumo.elogios.length === 0 && <p>Ainda não há elogios com comentário.</p>}
              {resumo.elogios.map((e, i) => (
                <article key={i} className="aval-item">
                  <div className="aval-item-topo">
                    <strong>{e.nome}</strong>
                    <small>{e.data}</small>
                  </div>
                  <div className="aval-estrelas">{estrelasTexto(Number(e.estrelas))}</div>
                  <p>{e.comentario}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default AvaliacoesLoja;