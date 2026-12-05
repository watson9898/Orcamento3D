# Orçamento 3D

Orçamento rápido de impressão 3D. Funciona offline, no celular (APK) ou no navegador.

- Anexe o arquivo fatiado (`.gcode.3mf` do Bambu Studio / OrcaSlicer, ou `.gcode`) e o app lê o peso e o tempo, ou digite à mão.
- Custo completo: filamento, energia, desgaste da impressora, reserva para falhas, seu trabalho e extras.
- Preço com o lucro escolhido (padrão 100% sobre o custo), pedido mínimo e taxa de loja online.
- Envie ao cliente pelo WhatsApp (texto pronto) ou como imagem.
- Histórico de orçamentos e acompanhamento do retorno do investimento.

## Testes
```
node web/test/calc.test.js
node web/test/parse.test.js
node web/test/ui_test.js <pasta_saida>
```

## APK
```
cd android
gradlew.bat :app:assembleRelease
```
