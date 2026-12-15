import { useEffect, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import api from "../../services/api.js";
import "./whatsapp.css";

const INTERVALO_MS = 3000;

function formatarTelefone(tel) {
  if (!tel) return "";
  let d = String(tel).replace(/\D/g, "");
  let ddi = "";
  if (d.startsWith("55") && d.length >= 12) {
    ddi = "+55 ";
    d = d.substring(2);
  }
  if (d.length === 11) return `${ddi}(${d.substring(0, 2)}) ${d.substring(2, 7)}-${d.substring(7)}`;
  if (d.length === 10) return `${ddi}(${d.substring(0, 2)}) ${d.substring(2, 6)}-${d.substring(6)}`;
  return ddi + d;
}

function srcQr(qr) {
  if (!qr) return "";
  return qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`;
}

function CartaoWhatsApp({ slug, slot, titulo, subtitulo, iniciarAutomatico = true }) {
  const [ativo, setAtivo] = useState(iniciarAutomatico);
  const [status, setStatus] = useState("DESCONECTADO");
  const [qr, setQr] = useState("");
  const [telefone, setTelefone] = useState("");
  const [erroRede, setErroRede] = useState(false);
  const [desconectando, setDesconectando] = useState(false);

  const consultar = useCallback(async () => {
    try {
      const { data } = await api.get(`/whatsapp/publico/${slug}/status?slot=${slot}`);
      setStatus(data.status || "DESCONECTADO");
      setQr(data.qr_base64 || "");
      setTelefone(data.telefone || "");
      setErroRede(false);
    } catch (err) {
      console.error(`Erro ao consultar status do WhatsApp (slot ${slot})`, err);
      setErroRede(true);
    }
  }, [slug, slot]);

  useEffect(() => {
    if (!ativo) return undefined;
    consultar();
    if (status === "CONECTADO") return undefined;
    const timer = setInterval(consultar, INTERVALO_MS);
    return () => clearInterval(timer);
  }, [ativo, consultar, status]);

  async function desconectar() {
    if (!window.confirm(`Tem certeza que deseja desconectar o ${titulo}?`)) {
      return;
    }
    try {
      setDesconectando(true);
      await api.post(`/whatsapp/publico/${slug}/desconectar?slot=${slot}`);
      setStatus("DESCONECTADO");
      setQr("");
      setTelefone("");
      if (slot === 2) setAtivo(false);
    } catch (err) {
      console.error("Erro ao desconectar", err);
      alert("Não foi possível desconectar agora. Tente novamente.");
    } finally {
      setDesconectando(false);
    }
  }

  return (
    <div className="wpp-card">
      <h2 className="wpp-titulo">{titulo}</h2>
      <p className="wpp-subtitulo">{subtitulo}</p>

      {!ativo && status !== "CONECTADO" && (
        <div className="wpp-inativo">
          <p>Opcional: conecte o segundo celular da loja para que os clientes dele também caiam direto no PDV.</p>
          <button
            type="button"
            className="wpp-btn-conectar"
            onClick={() => setAtivo(true)}
          >
            Conectar 2º WhatsApp
          </button>
        </div>
      )}

      {(ativo || status === "CONECTADO") && (
        <>
          {status === "CONECTADO" && (
            <div className="wpp-conectado">
              <div className="wpp-conectado-titulo">WhatsApp Conectado ✅</div>
              {telefone && <div className="wpp-conectado-numero">{formatarTelefone(telefone)}</div>}
              <button
                type="button"
                className="wpp-btn-desconectar"
                onClick={desconectar}
                disabled={desconectando}
              >
                {desconectando ? "Desconectando..." : "Desconectar aparelho"}
              </button>
            </div>
          )}

          {status === "AGUARDANDO_QR" && qr && (
            <div className="wpp-qr-bloco">
              <img className="wpp-qr" src={srcQr(qr)} alt={`QR Code ${titulo}`} />
              <ol className="wpp-passos">
                <li>Abra o <strong>{titulo}</strong> no celular</li>
                <li>Toque em <strong>Aparelhos conectados</strong></li>
                <li>Toque em <strong>Conectar um aparelho</strong></li>
                <li>Aponte a câmera para o <strong>QR Code</strong></li>
              </ol>
            </div>
          )}

          {(status === "DESCONECTADO" || (status === "AGUARDANDO_QR" && !qr)) && (
            <div className="wpp-aguarde">
              <div className="wpp-spinner"></div>
              <p>Gerando QR Code, aguarde...</p>
            </div>
          )}

          {erroRede && status !== "CONECTADO" && (
            <p className="wpp-erro">Sem conexão com o servidor. Tentando novamente...</p>
          )}
        </>
      )}
    </div>
  );
}

function Whatsapp() {
  const { slug } = useParams();

  return (
    <div className="wpp-page">
      <div className="wpp-grid">
        <CartaoWhatsApp
          slug={slug}
          slot={1}
          titulo="WhatsApp 1 (Principal)"
          subtitulo="Número principal de atendimento e robô"
          iniciarAutomatico={true}
        />
        <CartaoWhatsApp
          slug={slug}
          slot={2}
          titulo="WhatsApp 2 (Secundário)"
          subtitulo="Segundo aparelho da loja (agenda unificada no PDV)"
          iniciarAutomatico={false}
        />
      </div>
    </div>
  );
}

export default Whatsapp;
