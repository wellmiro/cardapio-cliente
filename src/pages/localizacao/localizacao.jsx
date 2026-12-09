import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import api from "../../services/api.js";
import "./localizacao.css";

function Localizacao() {
  const { id_pedido } = useParams();
  // estados: "inicial" | "buscando" | "enviando" | "enviado" | "erro"
  const [estado, setEstado] = useState("inicial");
  const [tipoErro, setTipoErro] = useState(""); // "permissao" | "outro"
  const ocupadoRef = useRef(false);
  const enviadoRef = useRef(false);

  const enviarLocalizacao = useCallback(async (latitude, longitude) => {
    try {
      setEstado("enviando");
      await api.post(`/pedidos/publico/${id_pedido}/localizacao`, { latitude, longitude });
      enviadoRef.current = true;
      setEstado("enviado");
    } catch (err) {
      console.error("Erro ao enviar localização", err);
      setTipoErro("outro");
      setEstado("erro");
    } finally {
      ocupadoRef.current = false;
    }
  }, [id_pedido]);

  const capturar = useCallback(() => {
    if (ocupadoRef.current || enviadoRef.current) return;

    if (!navigator.geolocation) {
      setTipoErro("outro");
      setEstado("erro");
      return;
    }

    ocupadoRef.current = true;
    setEstado("buscando");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        enviarLocalizacao(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        console.error("Erro de GPS", err);
        ocupadoRef.current = false;
        setTipoErro(err.code === 1 ? "permissao" : "outro");
        setEstado("erro");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [enviarLocalizacao]);

  // Tenta capturar automaticamente ao abrir
  useEffect(() => {
    capturar();
  }, [capturar]);

  return (
    <div className="loc-page">
      <div className="loc-card">
        {estado === "enviado" ? (
          <div className="loc-sucesso">
            <div className="loc-icone-grande">✅</div>
            <h1>Localização enviada com sucesso!</h1>
            <p>O motoboy já recebeu sua rota ✅</p>
          </div>
        ) : (
          <>
            <div className="loc-icone-grande">📍</div>
            <h1>Sua localização para a entrega</h1>
            <p className="loc-sub">É só um toque. Não precisa digitar nada.</p>

            {(estado === "buscando" || estado === "enviando") && (
              <div className="loc-status">
                <div className="loc-spinner"></div>
                <span>{estado === "buscando" ? "Obtendo sua localização..." : "Enviando ao motoboy..."}</span>
              </div>
            )}

            {estado === "erro" && (
              <div className="loc-erro">
                {tipoErro === "permissao" ? (
                  <>
                    <strong>A localização está bloqueada.</strong>
                    <ul>
                      <li>Toque no <b>cadeado</b> (ou ícone de ajustes) ao lado do endereço do site e permita <b>Localização</b>.</li>
                      <li>Confira se o <b>GPS do celular</b> está ligado.</li>
                      <li>Depois toque em <b>Tentar novamente</b>.</li>
                    </ul>
                  </>
                ) : (
                  <strong>Não conseguimos obter ou enviar sua localização. Verifique o GPS e a internet e tente de novo.</strong>
                )}
              </div>
            )}

            {estado === "erro" ? (
              <button type="button" className="loc-btn" onClick={capturar}>
                Tentar novamente
              </button>
            ) : (
              <button
                type="button"
                className="loc-btn"
                onClick={capturar}
                disabled={estado === "buscando" || estado === "enviando"}
              >
                📍 Enviar minha localização ao motoboy
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default Localizacao;