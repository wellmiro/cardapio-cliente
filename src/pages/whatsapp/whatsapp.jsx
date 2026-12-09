import { useEffect, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import api from "../../services/api.js";
import "./whatsapp.css";

const INTERVALO_MS = 3000;

function formatarTelefone(tel) {
  if (!tel) return "";
  let d = String(tel).replace(/\D/g, "");
  // remove sufixo tipo "@c.us" já tratado pelo replace; mantém só dígitos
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

function Whatsapp() {
  const { slug } = useParams();
  const [status, setStatus] = useState("DESCONECTADO");
  const [qr, setQr] = useState("");
  const [telefone, setTelefone] = useState("");
  const [erroRede, setErroRede] = useState(false);
  const [desconectando, setDesconectando] = useState(false);

  const consultar = useCallback(async () => {
    try {
      const { data } = await api.get(`/whatsapp/publico/${slug}/status`);
      setStatus(data.status || "DESCONECTADO");
      setQr(data.qr_base64 || "");
      setTelefone(data.telefone || "");
      setErroRede(false);
    } catch (err) {
      console.error("Erro ao consultar status do WhatsApp", err);
      setErroRede(true);
    }
  }, [slug]);

  // Consulta ao abrir e a cada 3s enquanto NÃO estiver conectado
  useEffect(() => {
    consultar();
    if (status === "CONECTADO") return undefined;
    const timer = setInterval(consultar, INTERVALO_MS);
    return () => clearInterval(timer);
  }, [consultar, status]);

  async function desconectar() {
    if (!window.confirm("Tem certeza que deseja desconectar o aparelho? O robô deixará de enviar mensagens até você conectar de novo.")) {
      return;
    }
    try {
      setDesconectando(true);
      await api.post(`/whatsapp/publico/${slug}/desconectar`);
      setStatus("DESCONECTADO");
      setQr("");
      setTelefone("");
    } catch (err) {
      console.error("Erro ao desconectar", err);
      alert("Não foi possível desconectar agora. Tente novamente.");
    } finally {
      setDesconectando(false);
    }
  }

  return (
    <div className="wpp-page">
      <div className="wpp-card">
        <h1 className="wpp-titulo">Robô do WhatsApp</h1>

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
            <img className="wpp-qr" src={srcQr(qr)} alt="QR Code para conectar o WhatsApp" />
            <ol className="wpp-passos">
              <li>Abra o <strong>WhatsApp da loja</strong></li>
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
      </div>
    </div>
  );
}

export default Whatsapp;