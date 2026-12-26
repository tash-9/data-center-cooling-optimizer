FROM python:3.12-slim
WORKDIR /app
COPY ml/requirements.txt ./ml/requirements.txt
COPY services/prediction/requirements.txt ./services/prediction/requirements.txt
RUN pip install --no-cache-dir -r services/prediction/requirements.txt
COPY ml ./ml
COPY services/__init__.py ./services/__init__.py
COPY services/prediction ./services/prediction
ENV PYTHONPATH=/app
ENV PREDICTION_MODEL=linear
RUN python ml/training.py
EXPOSE 8001
CMD ["uvicorn", "services.prediction.app:app", "--host", "0.0.0.0", "--port", "8001"]
